"""Stock faceting vocabulary for independently designed SMD ERP.

Purity grade is descriptive only: no BIS hallmark or lab certificate verification.
"""
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

METAL_FORMS = ('BAR','COIN','GRAIN','SCRAP','CASTING','SHEET','WIRE','FINISHED_JEWELLERY','OTHER')
METAL_COLOURS = ('YELLOW','WHITE','ROSE','GREEN','MIXED','NOT_SPECIFIED')
JEWELLERY_STYLES = ('TRADITIONAL','BRIDAL','CONTEMPORARY','MINIMAL','TEMPLE','ANTIQUE','EVERYDAY','OTHER')
SETTINGS = ('PRONG','BEZEL','PAVE','CHANNEL','HALO','FLUSH','NONE','OTHER')
STAGES = ('RAW','WORK_IN_PROGRESS','FINISHED','REPAIR','OTHER')
STONE_ORIGINS = ('NATURAL','LAB_GROWN','UNKNOWN')
STONE_SHAPES = ('ROUND','OVAL','CUSHION','PEAR','PRINCESS','EMERALD','MARQUISE','RADIANT','HEART','ASSCHER','OTHER','UNKNOWN')
STONE_CUTS = ('EXCELLENT','VERY_GOOD','GOOD','FAIR','POOR','NOT_GRADED','UNKNOWN')
STONE_TREATMENTS = ('NONE_REPORTED','TREATED','UNKNOWN')
STONE_LABS = ('GIA','IGI','HRD','OTHER','NONE')

FACET_OPTIONS = {
    'metal_form': METAL_FORMS,
    'metal_colour': METAL_COLOURS,
    'jewellery_style': JEWELLERY_STYLES,
    'setting_style': SETTINGS,
    'work_stage': STAGES,
    'stone_origin': STONE_ORIGINS,
    'stone_shape': STONE_SHAPES,
    'stone_cut': STONE_CUTS,
    'stone_treatment': STONE_TREATMENTS,
    'stone_lab': STONE_LABS,
}
CLASS_FIELDS = (*FACET_OPTIONS, 'stone_colour', 'stone_clarity', 'stone_certificate')

class ItemClassification(BaseModel):
    model_config=ConfigDict(extra='forbid')
    metal_form: str = ''
    metal_colour: str = ''
    jewellery_style: str = ''
    setting_style: str = ''
    work_stage: str = ''
    stone_origin: str = ''
    stone_shape: str = ''
    stone_cut: str = ''
    stone_treatment: str = ''
    stone_lab: str = ''
    stone_colour: str = Field(default='', max_length=40)
    stone_clarity: str = Field(default='', max_length=40)
    stone_certificate: str = Field(default='', max_length=100)

    @field_validator('*',mode='before')
    @classmethod
    def strip_caps(cls,value):
        if not isinstance(value,str):
            raise ValueError('Classification values must be strings')
        return value.strip().upper()

    @field_validator(*FACET_OPTIONS.keys())
    @classmethod
    def valid_choice(cls,value,info):
        if value and value not in FACET_OPTIONS[info.field_name]:
            raise ValueError(f'Unsupported {info.field_name} category')
        return value


def fineness_ppt(purity:str,metal:str) -> int | None:
    """A recorded percent converts to parts per thousand (ppt), not certification."""
    if metal=='NONE':
        return None
    try:
        val=Decimal(purity)
    except InvalidOperation as exc:
        raise HTTPException(422,'Invalid purity') from exc
    if not val.is_finite() or val < 0 or val > 100:
        raise HTTPException(422,'Purity must be between 0 and 100')
    if val==0:
        return None
    return int((val*10).quantize(Decimal('1'),rounding=ROUND_HALF_UP))


def purity_grade(metal:str,ppt:int|None) -> str:
    # Quality descriptions are not a legal hallmark statement.
    if ppt is None: return ''
    if metal=='GOLD':
        return {585:'14K585',750:'18K750',833:'20K833',916:'22K916',958:'23K958',995:'24KS995',999:'24KF999'}.get(ppt,f'{ppt} PPT')
    if metal=='SILVER':
        return {800:'800',835:'835',900:'900',925:'925',970:'970',990:'990'}.get(ppt,f'{ppt} PPT')
    return f'{ppt} PPT'
