import { randomUUID } from 'node:crypto'
import {
  normalizeAddress,
  type AddressField,
  type AddressFields,
  type SavedEntry,
  type SavedAddress,
  type ImportReview,
} from '../shared/savedData'
import { fromTables } from './arcSwitch/chromium'

// Chromium FieldType integers are persisted. Restrict both the SQL and
// the conversion to address book fields. Form history and payment data
// are separate stores and are never requested.
// components/autofill/core/browser/{field_types.h,webdata/addresses/address_autofill_table.cc}
const fields = new Map<number, AddressField | 'street-address'>([
  [3, 'given-name'],
  [4, 'additional-name'],
  [5, 'family-name'],
  [7, 'name'],
  [9, 'email'],
  [14, 'tel'],
  [30, 'address-line1'],
  [31, 'address-line2'],
  [33, 'address-level2'],
  [34, 'address-level1'],
  [35, 'postal-code'],
  [36, 'country'],
  [60, 'organization'],
  [77, 'street-address'],
  [83, 'address-line3'],
])
export const invalidAddressFile =
  'Choose the Web Data file for this Profile from a closed copy of Arc. Only local address book entries are supported.'

function readAddresses(path: string, legacy = false) {
  const people = legacy ? 'local_addresses' : 'addresses'
  const tokens = legacy ? 'local_addresses_type_tokens' : 'address_type_tokens'
  const tables = {
    [people]: legacy ? ['guid'] : ['guid', 'record_type'],
    [tokens]: ['guid', 'type', 'value'],
  }
  return fromTables(path, tables, (db) => {
    const rows = new Map<string, AddressFields>()
    const overflow = new Set<string>()
    const street = new Map<string, string[]>()
    // AutofillProfile::RecordType::kLocalOrSyncable is 0. Account records
    // belong to the account provider and are not part of this selection.
    const where = legacy ? '' : ' WHERE record_type=0'
    for (const { guid } of db
      .prepare('SELECT guid FROM main.' + people + ' NOT INDEXED' + where + ' LIMIT 2001')
      .iterate()) {
      if (typeof guid === 'string' && guid.length > 0 && guid.length < 128) rows.set(guid, {})
    }
    if (rows.size > 2000) throw Error(invalidAddressFile)
    let n = 0
    for (const { guid, type, value } of db
      .prepare(
        'SELECT guid,type,substr(value,1,1537) AS value FROM main.' +
          tokens +
          ' NOT INDEXED WHERE type IN (' +
          [...fields.keys()].join(',') +
          ') LIMIT 50001',
      )
      .iterate()) {
      if (++n > 50000) throw Error(invalidAddressFile)
      if (
        typeof guid !== 'string' ||
        typeof type !== 'number' ||
        typeof value !== 'string' ||
        !value.trim()
      )
        continue
      const record = rows.get(guid)
      const key = fields.get(type)
      if (!record || !key) continue
      if (key === 'street-address') {
        const lines = value
          .split(/\r\n|\r|\n/)
          .map((x) => x.trim())
          .filter(Boolean)
        if (lines.length > 3) overflow.add(guid)
        else street.set(guid, lines)
      } else if (record[key] && record[key] !== value) overflow.add(guid)
      else record[key] = value
    }
    return [...rows].map(([guid, record]) => {
      if (overflow.has(guid)) return
      const lines = street.get(guid)
      if (lines)
        for (const [i, line] of lines.entries())
          record[('address-line' + (i + 1)) as AddressField] ??= line
      return normalizeAddress(record)
    })
  })
}

export function prepareAddresses(path: string, existing: SavedEntry[]) {
  const source = readAddresses(path) ?? readAddresses(path, true)
  if (!source) throw Error(invalidAddressFile)
  const review: ImportReview = {
    id: randomUUID(),
    ready: 0,
    duplicates: 0,
    unsupported: 0,
    conflicts: 0,
  }
  const seen = new Set(
    existing.flatMap((e) =>
      e.kind === 'addresses' ? [JSON.stringify(normalizeAddress(e.fields))] : [],
    ),
  )
  const additions: SavedAddress[] = []
  for (const fields of source) {
    if (!fields) {
      review.unsupported++
      continue
    }
    const identity = JSON.stringify(fields)
    if (seen.has(identity)) {
      review.duplicates++
      continue
    }
    additions.push({ id: randomUUID(), kind: 'addresses', fields })
    seen.add(identity)
  }
  review.ready = additions.length
  return { review, additions }
}
