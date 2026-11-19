import { SORT_FIELDS, DEFAULT_SORT_RULES, MAX_SORT_LEVELS } from '../inventoryQuery';
import type { SortRule, StockSort, SortDirection } from '../inventoryQuery';

type Props = { rules: SortRule[]; onChange: (rules: SortRule[]) => void };
const SECTIONS = ['Identity', 'Gold & metal', 'Diamonds', 'Operations', 'Finance'] as const;

const PRESETS: { id: string; name: string; rules: SortRule[] }[] = [
  { id: 'tag', name: 'Tag number', rules: [{ field: 'tag', direction: 'asc' }] },
  { id: 'goldPurity', name: 'Gold: purity → fine gold → tag', rules: [
    { field: 'purity', direction: 'desc' }, { field: 'gold', direction: 'desc' }, { field: 'tag', direction: 'asc' },
  ] },
  { id: 'goldWeight', name: 'Gold: heaviest gross → net → tag', rules: [
    { field: 'gross', direction: 'desc' }, { field: 'net', direction: 'desc' }, { field: 'tag', direction: 'asc' },
  ] },
  { id: 'goldCategory', name: 'Gold: category → purity → gold weight', rules: [
    { field: 'category', direction: 'asc' }, { field: 'purity', direction: 'desc' }, { field: 'gold', direction: 'desc' },
  ] },
  { id: 'diamondWeight', name: 'Diamond: highest carats → stone count', rules: [
    { field: 'diamond', direction: 'desc' }, { field: 'stoneCount', direction: 'desc' }, { field: 'tag', direction: 'asc' },
  ] },
  { id: 'diamondGrade', name: 'Diamond: shape → colour → clarity', rules: [
    { field: 'shape', direction: 'asc' }, { field: 'colour', direction: 'asc' }, { field: 'clarity', direction: 'asc' },
  ] },
  { id: 'diamondOrigin', name: 'Diamond: origin → shape → carats', rules: [
    { field: 'origin', direction: 'asc' }, { field: 'shape', direction: 'asc' }, { field: 'diamond', direction: 'desc' },
  ] },
  { id: 'design', name: 'Design code → collection → tag', rules: [
    { field: 'design', direction: 'asc' }, { field: 'collection', direction: 'asc' }, { field: 'tag', direction: 'asc' },
  ] },
  { id: 'location', name: 'Location → category → tag', rules: [
    { field: 'location', direction: 'asc' }, { field: 'category', direction: 'asc' }, { field: 'tag', direction: 'asc' },
  ] },
  { id: 'jangad', name: 'Outstanding Jangad first → holder', rules: [
    { field: 'onJangad', direction: 'desc' }, { field: 'holder', direction: 'asc' }, { field: 'tag', direction: 'asc' },
  ] },
  { id: 'expensive', name: 'Highest book cost first', rules: [
    { field: 'cost', direction: 'desc' }, { field: 'tag', direction: 'asc' },
  ] },
  { id: 'photo', name: 'Missing photos first', rules: [
    { field: 'photo', direction: 'asc' }, { field: 'category', direction: 'asc' }, { field: 'tag', direction: 'asc' },
  ] },
];

const description = (rule: SortRule) =>
  (SORT_FIELDS.find(option => option.field === rule.field)?.label ?? rule.field)
  + (rule.direction === 'asc' ? ' ↑' : ' ↓');

export function StockSortBuilder({ rules, onChange }: Props) {
  const setRule = (index: number, update: Partial<SortRule>) =>
    onChange(rules.map((rule, i) => i === index ? { ...rule, ...update } : rule));

  const addRule = () => {
    const next = SORT_FIELDS.find(option => !rules.some(rule => rule.field === option.field));
    if (next && rules.length < MAX_SORT_LEVELS) onChange([...rules, { field: next.field, direction: 'asc' }]);
  };
  const shiftRule = (index: number, step: number) => {
    const target = index + step;
    if (target < 0 || target >= rules.length) return;
    const next = [...rules];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };
  const presetName = PRESETS.find(preset => JSON.stringify(preset.rules) === JSON.stringify(rules))?.id ?? 'custom';
  return <section className="sort-builder" aria-label="Advanced jewellery inventory sorting">
    <div className="sort-builder-heading">
      <div><h3>Detailed sorting</h3><p>Choose up to three ordered priorities. Each has its own direction.</p></div>
      <label className="control sort-preset"><span>Ready-made order</span>
        <select value={presetName} onChange={e => {
          const preset = PRESETS.find(p => p.id === e.target.value);
          if (preset) onChange(preset.rules.map(rule => ({ ...rule })));
        }}>
          <option value="custom" disabled>Custom order</option>
          {PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
    </div>
    <div className="sort-levels">
      {rules.map((rule, index) => <div className="sort-level" key={rule.field}>
        <span className="sort-level-number">{index + 1}</span>
        <label className="control sort-field"><span>{index === 0 ? 'Sort first by' : index === 1 ? 'Then by' : 'Finally by'}</span>
          <select value={rule.field} onChange={e => setRule(index, { field: e.target.value as StockSort })}>
            {SECTIONS.map(section => <optgroup key={section} label={section}>
              {SORT_FIELDS.filter(field => field.section === section).map(option =>
                <option key={option.field} value={option.field}
                  disabled={rules.some((candidate, i) => i !== index && candidate.field === option.field)}>
                  {option.label}
                </option>)}
            </optgroup>)}
          </select>
        </label>
        <label className="control sort-direction"><span>Direction</span>
          <select value={rule.direction}
            onChange={e => setRule(index, { direction: e.target.value as SortDirection })}>
            <option value="asc">Ascending ↑</option><option value="desc">Descending ↓</option>
          </select>
        </label>
        <div className="sort-level-actions">
          <button className="button subtle" type="button" disabled={index === 0}
            onClick={() => shiftRule(index, -1)} aria-label={'Move priority ' + (index + 1) + ' earlier'}>↑</button>
          <button className="button subtle" type="button" disabled={index === rules.length - 1}
            onClick={() => shiftRule(index, 1)} aria-label={'Move priority ' + (index + 1) + ' later'}>↓</button>
          {rules.length > 1 && <button className="button subtle" type="button"
            onClick={() => onChange(rules.filter((_, i) => i !== index))}
            aria-label={'Remove sorting priority ' + (index + 1)}>Remove</button>}
        </div>
      </div>)}
    </div>
    <div className="sort-builder-bottom">
      <button type="button" className="button subtle" disabled={rules.length >= MAX_SORT_LEVELS}
        onClick={addRule}>+ Add sorting level</button>
      <button type="button" className="text-action" onClick={() => onChange(DEFAULT_SORT_RULES.map(x => ({ ...x })))}>Reset order</button>
      <span className="sort-status" aria-live="polite">
        {rules.map(description).join(' → ')} · Unknown values last · Tag as final tie-break
      </span>
    </div>
  </section>;
}
