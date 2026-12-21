/**
 * What the search field offers while the shopper types: popular searches, categories and
 * products, as an ARIA combobox list. Arrow keys move, Enter chooses, Escape closes.
 */
import type { StoreSearchSuggestions } from '@storeforge/contracts';
import { formatMoney } from '@storeforge/ui';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
} from 'react';

export interface Choice {
  kind: 'query' | 'category' | 'product';
  /** The words to search for, or a slug. */
  value: string;
  label: string;
  note?: string;
}

const GROUPS = [
  { kind: 'query', label: 'Popular searches' },
  { kind: 'category', label: 'Categories' },
  { kind: 'product', label: 'Products' },
] as const;
const DELAY = 200;

function choicesOf(data: StoreSearchSuggestions): Choice[] {
  return [
    ...data.queries.map((q) => ({ kind: 'query' as const, value: q, label: q })),
    ...data.categories.map((c) => ({ kind: 'category' as const, value: c.slug, label: c.name })),
    ...data.products.map((p) => ({
      kind: 'product' as const,
      value: p.slug,
      label: p.title,
      note: formatMoney(p.priceFrom),
    })),
  ];
}

interface ListProps {
  id: string;
  choices: readonly Choice[];
  open: boolean;
  active: number;
  onChoose: (choice: Choice) => void;
}

export function useSuggestions(onChoose: (choice: Choice) => void) {
  const id = useId();
  const [choices, setChoices] = useState<readonly Choice[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const request = useRef<AbortController>(null);

  const close = useCallback(() => {
    clearTimeout(timer.current);
    request.current?.abort();
    setOpen(false);
    setActive(-1);
  }, []);
  useEffect(() => close, [close]);

  function ask(q: string, delay: number) {
    clearTimeout(timer.current);
    request.current?.abort();
    setActive(-1);
    timer.current = setTimeout(() => {
      const controller = new AbortController();
      request.current = controller;
      void fetch(`/api/v1/store/search/suggest?${new URLSearchParams({ q: q.trim() })}`, {
        signal: controller.signal,
      })
        .then(async (res) => {
          if (!res.ok) return;
          const found = choicesOf((await res.json()) as StoreSearchSuggestions);
          if (controller.signal.aborted) return;
          setChoices(found);
          setOpen(found.length > 0);
        })
        // Suggestions are an extra; the field still searches on Enter.
        .catch(() => undefined);
    }, delay);
  }

  function choose(choice: Choice) {
    close();
    onChoose(choice);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) return ask(event.currentTarget.value, 0);
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // -1 is the field itself, so the arrows come round to what was typed.
      setActive(((active + 1 + step + choices.length + 1) % (choices.length + 1)) - 1);
    } else if (event.key === 'Enter' && open && active >= 0) {
      event.preventDefault();
      choose(choices[active]!);
    } else if (event.key === 'Escape' && open) {
      // Closes the list only; the next Escape closes the search.
      event.preventDefault();
      close();
    } else if (event.key === 'Enter' || event.key === 'Tab') close();
  }

  const input: InputHTMLAttributes<HTMLInputElement> = {
    role: 'combobox',
    'aria-autocomplete': 'list',
    'aria-expanded': open,
    'aria-controls': id,
    'aria-activedescendant': open && active >= 0 ? `${id}-${active}` : undefined,
    autoComplete: 'off',
    onKeyDown,
    onClick: (e) => ask(e.currentTarget.value, 0),
    onInput: (e) => ask(e.currentTarget.value, DELAY),
    onBlur: close,
  };
  return {
    input,
    close,
    list: { id, choices, open, active, onChoose: choose } satisfies ListProps,
  };
}

export function SuggestionList({ id, choices, open, active, onChoose }: ListProps) {
  return (
    <>
      <div
        id={id}
        role="listbox"
        aria-label="Search suggestions"
        hidden={!open}
        className="absolute top-full right-0 w-full max-h-[70dvh] overflow-y-auto bg-light-surface-container-lowest border border-light-outline-variant rounded-sm py-xs"
      >
        {GROUPS.map((group) => {
          const own = choices.filter((c) => c.kind === group.kind);
          if (own.length === 0) return null;
          return (
            <div key={group.kind} role="group" aria-label={group.label}>
              <p
                aria-hidden="true"
                className="px-md py-xs font-mono text-mono-sm uppercase text-light-on-surface-variant"
              >
                {group.label}
              </p>
              {own.map((choice) => {
                const at = choices.indexOf(choice);
                return (
                  <div
                    key={choice.value}
                    id={`${id}-${at}`}
                    role="option"
                    aria-selected={at === active}
                    // The field keeps the focus, so the list is still there for the click.
                    onPointerDown={(e) => e.preventDefault()}
                    onClick={() => onChoose(choice)}
                    className="flex min-h-11 items-center justify-between gap-md px-md cursor-pointer font-body text-body-md text-light-on-surface hover:bg-light-surface-container-low aria-selected:bg-light-surface-container-low"
                  >
                    <span className="truncate">{choice.label}</span>
                    {choice.note ? (
                      <span className="shrink-0 font-mono text-mono-sm tabular-nums">
                        {choice.note}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <span role="status" className="sr-only">
        {open ? `${choices.length} ${choices.length === 1 ? 'suggestion' : 'suggestions'}` : ''}
      </span>
    </>
  );
}
