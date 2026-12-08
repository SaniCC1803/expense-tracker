import { useTranslation } from 'react-i18next';
import type { Category } from '../../../shared/src/schemas.ts';
import { categoryName } from '../lib/format.ts';

interface Props {
  categories: Category[];
  selected: number[];
  onToggle: (id: number) => void;
  size?: 'lg' | 'sm';
}

export default function CategoryChips({ categories, selected, onToggle, size = 'lg' }: Props) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap gap-2">
      {categories.map((c) => {
        const on = selected.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(c.id)}
            className={`flex items-center gap-2 rounded-full border-2 font-medium transition ${size === 'lg' ? 'min-h-12 px-4 text-lg' : 'min-h-10 px-3'}`}
            style={on ? { backgroundColor: c.color, borderColor: c.color, color: 'white' } : { borderColor: c.color + '66', color: '#0f172a', backgroundColor: 'white' }}
          >
            {!on && <span className="h-3 w-3 rounded-full" style={{ backgroundColor: c.color }} />}
            {categoryName(c, t)}
          </button>
        );
      })}
    </div>
  );
}
