import { useState, type ChangeEvent, type FormEvent } from 'react';

import {
  Button,
  Field,
  Flex,
  Searchbar,
  SingleSelect,
  SingleSelectOption,
  TextInput,
} from '@strapi/design-system';

import type { ApiMailLogListResult } from '../../api/mail-log/mail-log.types';
import { MAIL_KINDS } from '../../domain/mail-log/mail-log.types';
import {
  MAIL_LOG_GROUPS,
  type MailLogFilterValues,
  type MailLogTranslate,
} from './mail-log.helper';

const ALL_KINDS = 'all';

export interface MailLogFiltersProps {
  counts: ApiMailLogListResult['counts'] | undefined;
  filters: MailLogFilterValues;
  onChange: (patch: Partial<MailLogFilterValues>) => void;
  translate: MailLogTranslate;
}

export const MailLogFilters = ({ counts, filters, onChange, translate }: MailLogFiltersProps) => {
  const [searchInput, setSearchInput] = useState(filters.search);

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    onChange({ search: searchInput.trim() });
  };

  return (
    <div className="mail-log__toolbar">
      <Flex aria-label={translate('group.label')} gap={2} role="group" wrap="wrap">
        {([undefined, ...MAIL_LOG_GROUPS] as const).map((group) => (
          <Button
            aria-pressed={filters.group === group}
            key={group ?? 'all'}
            onClick={() => onChange({ group })}
            size="S"
            variant={filters.group === group ? 'default' : 'tertiary'}
          >
            {translate(`group.${group ?? 'all'}`, { count: counts?.[group ?? 'all'] ?? 0 })}
          </Button>
        ))}
      </Flex>
      <div className="mail-log__filters">
        <form className="mail-log__search" onSubmit={onSearch}>
          <Searchbar
            clearLabel={translate('filter.searchClear')}
            name="mail-log-search"
            onChange={(event: ChangeEvent<HTMLInputElement>) => setSearchInput(event.target.value)}
            onClear={() => {
              setSearchInput('');
              onChange({ search: '' });
            }}
            placeholder={translate('filter.searchPlaceholder')}
            value={searchInput}
          >
            {translate('filter.search')}
          </Searchbar>
          <Button size="M" type="submit" variant="secondary">
            {translate('filter.searchSubmit')}
          </Button>
        </form>
        <Field.Root name="kind">
          <Field.Label>{translate('filter.kind')}</Field.Label>
          <SingleSelect
            onChange={(value) =>
              onChange({ kind: MAIL_KINDS.find((kind) => kind === String(value)) })
            }
            value={filters.kind ?? ALL_KINDS}
          >
            <SingleSelectOption value={ALL_KINDS}>{translate('filter.kindAll')}</SingleSelectOption>
            {MAIL_KINDS.map((kind) => (
              <SingleSelectOption key={kind} value={kind}>
                {translate(`kind.${kind}`)}
              </SingleSelectOption>
            ))}
          </SingleSelect>
        </Field.Root>
        {(['from', 'to'] as const).map((name) => (
          <Field.Root key={name} name={name}>
            <Field.Label>{translate(`filter.${name}`)}</Field.Label>
            <TextInput
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                onChange({ [name]: event.target.value })
              }
              type="date"
              value={filters[name]}
            />
          </Field.Root>
        ))}
      </div>
    </div>
  );
};
