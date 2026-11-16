"""Validated CSV/XLSX bulk stock onboarding and tag-named photo ZIP staging.

No spreadsheet formula execution or external network requests. Review before commit.
"""
from __future__ import annotations
import csv
import io
import json
import re
import zipfile
from pathlib import Path
from fastapi import HTTPException
from pydantic import ValidationError
from models import ItemCreate, ItemDetails
from catalog_taxonomy import ItemClassification, CLASS_FIELDS
from inventory_media import MAX_UPLOAD_BYTES, clean_image

MAX_SHEET_BYTES = 5 * 1024 * 1024
MAX_ROWS = 2000
MAX_COLUMNS = 70
MAX_ZIP_BYTES = 32 * 1024 * 1024
MAX_PHOTO_UNCOMPRESSED = 64 * 1024 * 1024
MAX_PHOTO_FILES = 100
TAG_NAME = re.compile(r'^[A-Za-z0-9._-]{3,80}$')
BASE_FIELDS=('tag','sku','description','kind','metal','purity','gross_g','diamond_ct',
             'pieces','location_id','custody','ownership','custodian_party_id')
ALL_COLUMNS=(*BASE_FIELDS,*(f'detail_{name}' for name in ItemDetails.model_fields),
             *(f'class_{name}' for name in CLASS_FIELDS),'components_json')
REQUIRED_FIELDS=('tag','sku','description','kind','metal','purity','gross_g')


def csv_template() -> bytes:
    out=io.StringIO(newline='')
    writer=csv.writer(out)
    writer.writerow(ALL_COLUMNS)
    return ('\ufeff'+out.getvalue()).encode('utf-8')


def _parse_table(file:bytes,filename:str) -> list[dict]:
    if not file or len(file)>MAX_SHEET_BYTES:
        raise HTTPException(413,'Inventory sheet must be below 5 MB')
    ext=Path(filename or '').suffix.lower()
    if ext=='.csv':
        try:
            source=io.StringIO(file.decode('utf-8-sig'),newline='')
            reader=csv.reader(source,strict=True)
            data=list(reader)
        except (UnicodeDecodeError,csv.Error) as exc:
            raise HTTPException(422,'Inventory CSV must be valid UTF-8') from exc
    elif ext=='.xlsx':
        try:
            import openpyxl
            with zipfile.ZipFile(io.BytesIO(file)) as zipped:
                if sum(i.file_size for i in zipped.infolist()) > 30 * 1024 * 1024:
                    raise HTTPException(413,'Excel workbook expands beyond allowed size')
            wb=openpyxl.load_workbook(io.BytesIO(file),read_only=True,data_only=False,keep_links=False)
            try:
                if len(wb.sheetnames)>5:
                    raise HTTPException(422,'Use a workbook with at most five sheets')
                ws=wb.worksheets[0]
                if ws.max_column and ws.max_column>MAX_COLUMNS:
                    raise HTTPException(422,'Too many inventory columns')
                if ws.max_row and ws.max_row>MAX_ROWS+1:
                    raise HTTPException(422,'At most 2000 stock rows per import')
                data=[]
                for row in ws.iter_rows():
                    if any(cell.data_type=='f' for cell in row):
                        raise HTTPException(422,'Spreadsheet formulas are not accepted in inventory imports')
                    values=[]
                    for cell in row:
                        value=cell.value
                        if value is None: values.append('')
                        elif isinstance(value,bool): values.append(str(value).lower())
                        elif isinstance(value,(int,float,str)): values.append(str(value).strip())
                        else: values.append(str(value))
                    data.append(values)
                    if len(data)>MAX_ROWS+1:
                        raise HTTPException(422,'At most 2000 stock rows per import')
            finally:wb.close()
        except HTTPException: raise
        except (zipfile.BadZipFile,ValueError,KeyError,RuntimeError) as exc:
            raise HTTPException(422,'Invalid XLSX workbook') from exc
    else:
        raise HTTPException(415,'Only CSV and XLSX inventory sheets are accepted')
    if not data:return []
    head=[str(v).strip().lower() for v in data[0]]
    if len(head)>MAX_COLUMNS:raise HTTPException(422,'Too many inventory columns')
    if len(set(head))!=len(head):raise HTTPException(422,'Duplicate import column header')
    missing=[k for k in REQUIRED_FIELDS if k not in head]
    unknown=[k for k in head if k and k not in ALL_COLUMNS]
    if missing or unknown:
        raise HTTPException(422,'Invalid import columns. Missing: '+', '.join(missing)+'; unknown: '+', '.join(unknown))
    if any(not h for h in head):raise HTTPException(422,'Blank import column header')
    if len(data)-1>MAX_ROWS:raise HTTPException(422,'At most 2000 rows are allowed')
    result=[]
    for row_idx, row in enumerate(data[1:],2):
        if len(row)>len(head) and any(str(x).strip() for x in row[len(head):]):
            raise HTTPException(422,f'Row {row_idx} contains extra cells')
        if not any(str(v).strip() for v in row):continue
        result.append((row_idx,{h:(str(row[i]).strip() if i<len(row) else '') for i,h in enumerate(head)}))
    return result


def prepared_records(raw:bytes,filename:str):
    parsed=_parse_table(raw,filename)
    errors=[]; models=[]; seen=set()
    for line,row in parsed:
        try:
            tag=row.get('tag','').strip().upper()
            if not TAG_NAME.fullmatch(tag):
                raise ValueError('Tag must be 3–80 letters, numbers, periods, hyphens or underscores for photo matching')
            if tag in seen: raise ValueError('Duplicate tag in spreadsheet')
            seen.add(tag)
            comps=[]
            if row.get('components_json'):
                comps=json.loads(row['components_json'])
                if not isinstance(comps,list):raise ValueError('components_json must be a JSON array')
            optional={'diamond_ct':'0','pieces':'1','location_id':'vault-main',
                      'custody':'OWN_STOCK','ownership':'OWNED','custodian_party_id':None}
            fields={k:row.get(k) or optional.get(k) for k in BASE_FIELDS}
            fields['tag']=tag
            fields['pieces']=int(fields['pieces'])
            fields['components']=comps
            fields['details']={k.removeprefix('detail_'):v for k,v in row.items() if k.startswith('detail_') and v}
            fields['classification']={k.removeprefix('class_'):v for k,v in row.items() if k.startswith('class_') and v}
            item=ItemCreate.model_validate(fields)
            models.append(item)
        except (ValueError,TypeError,ValidationError,json.JSONDecodeError) as exc:
            errors.append({'row':line,'tag':row.get('tag',''), 'error':str(exc)[:250]})
            if len(errors)>=100:break
    return models,errors,len(parsed)


def prepare_photo_zip(raw:bytes):
    """Returns [(tag, jpeg_bytes, original_filename)]; no file gets written yet."""
    if not raw or len(raw)>MAX_ZIP_BYTES:
        raise HTTPException(413,'Photo ZIP must be below 32 MB; split into multiple ZIPs')
    try:
        archive=zipfile.ZipFile(io.BytesIO(raw))
        with archive:
            entries=[i for i in archive.infolist() if not i.is_dir()]
            if len(entries)>MAX_PHOTO_FILES:
                raise HTTPException(422,'Limit each photo ZIP to 100 files')
            if sum(i.file_size for i in entries)>MAX_PHOTO_UNCOMPRESSED:
                raise HTTPException(413,'Photo ZIP expands beyond 64 MB')
            images=[]; seen=set()
            for item in entries:
                name=item.filename
                if '/' in name or '\\' in name or name.startswith('.'):
                    raise HTTPException(422,'Photo ZIP must contain flat filenames without subfolders')
                stem=Path(name).stem
                if Path(name).suffix.lower() not in ('.jpg','.jpeg','.png','.webp'):
                    raise HTTPException(422,f'Unsupported photo file: {name[:70]}')
                match=re.fullmatch(r'([A-Za-z0-9._-]{3,80}?)(?:__([1-8]))?',stem)
                if not match:
                    raise HTTPException(422,'Photo filenames must be TAG.jpg or TAG__2.png')
                tag=match.group(1).upper()
                key=(tag,int(match.group(2) or '1'))
                if key in seen: raise HTTPException(422,f'Duplicate photo slot for {tag}')
                seen.add(key)
                if item.file_size>MAX_UPLOAD_BYTES:
                    raise HTTPException(413,f'Image too large: {name[:70]}')
                cleaned=clean_image(archive.read(item))
                images.append((tag,cleaned,name))
            return images
    except zipfile.BadZipFile as exc:
        raise HTTPException(422,'Invalid ZIP archive') from exc
