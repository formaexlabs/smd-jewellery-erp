from pydantic import BaseModel, Field, ConfigDict
from typing import Literal
from datetime import date
from catalog_taxonomy import ItemClassification

class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid')

class Login(Strict):
    username: str
    password: str

class PartyCreate(Strict):
    name: str = Field(min_length=2, max_length=160)
    kind: Literal['CUSTOMER','SUPPLIER','KARIGAR','BROKER','OTHER']
    phone: str = Field(default='', max_length=40)
    gstin: str = Field(default='', max_length=25)

class LocationCreate(Strict):
    code: str = Field(min_length=2, max_length=32, pattern=r'^[A-Za-z0-9_-]+$')
    name: str = Field(min_length=2, max_length=120)
    kind: Literal['VAULT','SHOWROOM','DEPARTMENT','EXTERNAL']

class ComponentCreate(Strict):
    type: Literal['METAL','DIAMOND','GEMSTONE','OTHER']
    description: str = Field(min_length=1, max_length=120)
    metal: Literal['GOLD','SILVER','PLATINUM','NONE'] = 'NONE'
    purity: str = '0'
    gross_g: str = '0'
    carats: str = '0'
    pieces: int = Field(default=1, ge=1)
    shape: str = Field(default='', max_length=40)
    color: str = Field(default='', max_length=20)
    clarity: str = Field(default='', max_length=20)
    certificate_no: str = Field(default='', max_length=80)

class ItemCreate(Strict):
    tag: str = Field(min_length=3, max_length=80, pattern=r'^[A-Za-z0-9._/-]+$')
    sku: str = Field(min_length=2, max_length=80)
    description: str = Field(min_length=2, max_length=200)
    kind: Literal['BULLION','LOOSE_METAL','JEWELLERY','DIAMOND','GEMSTONE','OTHER']
    metal: Literal['GOLD','SILVER','PLATINUM','NONE']
    purity: str = '0'
    pieces: int = Field(default=1, ge=1)
    gross_g: str = '0'
    diamond_ct: str = '0'
    location_id: str = 'vault-main'
    custody: Literal['OWN_STOCK','JANGAD_IN','CLIENT_SAFE_CUSTODY'] = 'OWN_STOCK'
    ownership: Literal['OWNED','THIRD_PARTY'] = 'OWNED'
    custodian_party_id: str | None = None
    components: list[ComponentCreate] = Field(default_factory=list, max_length=100)
    details: "ItemDetails" = Field(default_factory=lambda: ItemDetails())
    classification: ItemClassification = Field(default_factory=ItemClassification)

class Transfer(Strict):
    location_id: str
    custody: Literal['OWN_STOCK','JANGAD_OUT','JANGAD_IN','CLIENT_SAFE_CUSTODY']
    party_id: str | None = None
    voucher_no: str = Field(min_length=3, max_length=50)
    note: str = Field(default='', max_length=500)

class Split(Strict):
    child_tag: str = Field(min_length=3, max_length=80, pattern=r'^[A-Za-z0-9._/-]+$')
    child_gross_g: str
    voucher_no: str = Field(min_length=3, max_length=50)
    note: str = Field(default='', max_length=500)

class JobIssue(Strict):
    bag_no: str = Field(min_length=3, max_length=80)
    item_id: str
    party_id: str
    process: str = Field(min_length=2, max_length=120)
    note: str = Field(default='', max_length=500)

class JobReceive(Strict):
    note: str = Field(default='', max_length=500)

class CountCreate(Strict):
    location_id: str

class CountScan(Strict):
    tag: str = Field(min_length=3, max_length=80)

class DiamondProfile(Strict):
    shape: str = Field(min_length=1, max_length=40)
    color: str = Field(min_length=1, max_length=30)
    clarity: str = Field(min_length=1, max_length=30)
    cut_grade: str = Field(default='', max_length=30)
    lab: str = Field(default='', max_length=80)
    certificate_no: str = Field(default='', max_length=100)
    fluorescence: str = Field(default='', max_length=40)
    treatment: str = Field(default='', max_length=80)
    provenance: str = Field(default='', max_length=200)

class OrderLine(Strict):
    item_id: str
    quoted_inr: str = '0'

class OrderCreate(Strict):
    order_no: str = Field(min_length=3, max_length=65)
    customer_id: str
    note: str = Field(default='', max_length=500)
    lines: list[OrderLine] = Field(min_length=1, max_length=100)

class AccountCreate(Strict):
    code: str = Field(min_length=2, max_length=45, pattern=r'^[A-Za-z0-9._/-]+$')
    name: str = Field(min_length=2, max_length=140)
    type: Literal['ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE']
    unit: Literal['INR','GOLD_FINE_G','SILVER_FINE_G','PLATINUM_FINE_G','DIAMOND_CT']

class LedgerLineCreate(Strict):
    account_id: str
    side: Literal['DR','CR']
    amount: str

class VoucherCreate(Strict):
    voucher_no: str = Field(min_length=3, max_length=65)
    description: str = Field(min_length=2, max_length=500)
    lines: list[LedgerLineCreate] = Field(min_length=2, max_length=100)

# v0.3 procurement and sales. All money is passed as decimal strings.
class PurchaseReceive(Strict):
    receipt_no: str = Field(min_length=3, max_length=65)
    supplier_id: str
    supplier_invoice_no: str = Field(default='', max_length=80)
    item: ItemCreate
    net_cost_inr: str
    input_tax_inr: str = '0'
    inventory_account_id: str
    payable_account_id: str
    input_tax_account_id: str | None = None

class SalesDispatch(Strict):
    invoice_no: str = Field(min_length=3, max_length=65)
    receivable_account_id: str
    sales_account_id: str
    cogs_account_id: str
    output_tax_account_id: str | None = None
    output_tax_inr: str = '0'
    note: str = Field(default='', max_length=500)

# v0.5: per-piece attributes. Style/SKU can be shared; physical tag is always unique.
class ItemDetails(Strict):
    jewellery_type: str = Field(default='', max_length=60)
    design_code: str = Field(default='', max_length=80)
    collection_name: str = Field(default='', max_length=80)
    size_label: str = Field(default='', max_length=40)
    size_system: str = Field(default='', max_length=32)
    hallmark_huid: str = Field(default='', max_length=80)
    finish: str = Field(default='', max_length=80)
    refinery_brand: str = Field(default='', max_length=100)
    refinery_serial: str = Field(default='', max_length=100)
    making_charge_inr: str = Field(default='0', max_length=30)
    remarks: str = Field(default='', max_length=1000)


# v0.7 party-wise custody: piece identity, never an anonymous aggregate quantity.
class PartyIssueCreate(Strict):
    party_id: str
    voucher_no: str = Field(min_length=3,max_length=60,pattern=r'^[A-Za-z0-9._/-]+$')
    tags: list[str] = Field(min_length=1,max_length=250)
    purpose: Literal['JANGAD','EXHIBITION','EVENT','SAMPLE','APPROVAL','OTHER'] = 'JANGAD'
    expected_return_date: date | None = None
    # A custody issue is temporary. Sale, gift or disposal needs separate accounting.
    returnable: Literal[True] = True
    charge_inr: Literal['0'] = '0'
    note: str = Field(default='',max_length=500)

class PartyReturnCreate(Strict):
    voucher_no: str = Field(min_length=3,max_length=60,pattern=r'^[A-Za-z0-9._/-]+$')
    line_ids: list[str] = Field(min_length=1,max_length=250)
    destination_location_id: str
    note: str = Field(default='',max_length=500)

class PartyReassignCreate(Strict):
    voucher_no: str = Field(min_length=3,max_length=60,pattern=r'^[A-Za-z0-9._/-]+$')
    line_ids: list[str] = Field(min_length=1,max_length=250)
    to_party_id: str
    note: str = Field(default='',max_length=500)

# v0.9: route stages are per uniquely tagged item; weight snapshots do not silently
# overwrite booked stock or create fabricated material-consumption transactions.
class ProductionOpen(Strict):
    order_no: str = Field(min_length=3,max_length=65,pattern=r'^[A-Za-z0-9._/-]+$')
    item_id: str
    stages: list[str] = Field(min_length=2,max_length=12)
    note: str = Field(default='',max_length=500)

class ProductionStageComplete(Strict):
    output_g: str
    recovered_g: str = '0'
    process_loss_g: str = '0'
    labour_inr: str = '0'
    note: str = Field(default='',max_length=500)

class VarianceReview(Strict):
    status: Literal['INVESTIGATING','RESOLVED_NO_ADJUSTMENT','ESCALATED']
    note: str = Field(min_length=15,max_length=1000)

class PartyCashSettlement(Strict):
    reference_no: str = Field(min_length=3,max_length=65,pattern=r'^[A-Za-z0-9._/-]+$')
    party_id: str
    direction: Literal['RECEIVED','PAID']
    amount_inr: str
    bank_account_id: str
    party_account_id: str
    note: str = Field(min_length=3,max_length=500)


class BatchPurchaseLine(Strict):
    item: ItemCreate
    net_cost_inr: str

class BatchPurchase(Strict):
    batch_no: str = Field(min_length=3,max_length=50,pattern=r'^[A-Za-z0-9._/-]+$')
    supplier_id: str
    supplier_invoice_no: str = Field(default='',max_length=80)
    inventory_account_id: str
    payable_account_id: str
    lines: list[BatchPurchaseLine] = Field(min_length=1,max_length=100)


# v1.0 controlled post-sale returns: one selected tag, once per original invoice.
class SalesReturnCreate(Strict):
    return_no: str = Field(min_length=3,max_length=65,pattern=r'^[A-Za-z0-9._/-]+$')
    invoice_id: str
    tags: list[str] = Field(min_length=1,max_length=100)
    location_id: str
    note: str = Field(min_length=10,max_length=500)
)
    tags: list[str] = Field(min_length=1,max_length=250)
    purpose: Literal['JANGAD','EXHIBITION','EVENT','SAMPLE','APPROVAL','OTHER'] = 'JANGAD'
    expected_return_date: date | None = None
    # Physical custody issues are returnable and must NEVER become an implicit sale.
    # A gift/disposal or paid transaction requires a separate accounting workflow.
    returnable: Literal[True] = True
    charge_inr: Literal['0'] = '0'
    note: str = Field(default='',max_length=500)

class PartyReturnCreate(Strict):
    voucher_no: str = Field(min_length=3,max_length=60,pattern=r'^[A-Za-z0-9._/-]+$')
    line_ids: list[str] = Field(min_length=1,max_length=250)
    destination_location_id: str
    note: str = Field(default='',max_length=500)

class PartyReassignCreate(Strict):
    voucher_no: str = Field(min_length=3,max_length=60,pattern=r'^[A-Za-z0-9._/-]+$')
    line_ids: list[str] = Field(min_length=1,max_length=250)
    to_party_id: str
    note: str = Field(default='',max_length=500)

# v0.9: route stages are per uniquely tagged item; weight snapshots do not silently
# overwrite booked stock or create fabricated material-consumption transactions.
class ProductionOpen(Strict):
    order_no: str = Field(min_length=3,max_length=65,pattern=r'^[A-Za-z0-9._/-]+$')
    item_id: str
    stages: list[str] = Field(min_length=2,max_length=12)
    note: str = Field(default='',max_length=500)

class ProductionStageComplete(Strict):
    output_g: str
    recovered_g: str = '0'
    process_loss_g: str = '0'
    labour_inr: str = '0'
    note: str = Field(default='',max_length=500)

class VarianceReview(Strict):
    status: Literal['INVESTIGATING','RESOLVED_NO_ADJUSTMENT','ESCALATED']
    note: str = Field(min_length=15,max_length=1000)

class PartyCashSettlement(Strict):
    reference_no: str = Field(min_length=3,max_length=65,pattern=r'^[A-Za-z0-9._/-]+$')
    party_id: str
    direction: Literal['RECEIVED','PAID']
    amount_inr: str
    bank_account_id: str
    party_account_id: str
    note: str = Field(min_length=3,max_length=500)


class BatchPurchaseLine(Strict):
    item: ItemCreate
    net_cost_inr: str

class BatchPurchase(Strict):
    batch_no: str = Field(min_length=3,max_length=50,pattern=r'^[A-Za-z0-9._/-]+$')
    supplier_id: str
    supplier_invoice_no: str = Field(default='',max_length=80)
    inventory_account_id: str
    payable_account_id: str
    lines: list[BatchPurchaseLine] = Field(min_length=1,max_length=100)


# v1.0 controlled post-sale returns: one selected tag, once per original invoice.
class SalesReturnCreate(Strict):
    return_no: str = Field(min_length=3,max_length=65,pattern=r'^[A-Za-z0-9._/-]+$')
    invoice_id: str
    tags: list[str] = Field(min_length=1,max_length=100)
    location_id: str
    note: str = Field(min_length=10,max_length=500)
