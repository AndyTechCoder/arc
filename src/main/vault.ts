import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scrypt } from 'node:crypto'
import {
  loginOrigin,
  normalizeAddress,
  addressLabel,
  cardNumber,
  cardName,
  currentCard,
  type AddressInput,
  type ManagerRequest,
  type ManagerDestination,
  type ManagerView,
  type EntryDescription,
  type SavedEntry,
} from '../shared/savedData'

import { prepareAddresses, invalidAddressFile } from './addressImport'
import { preparePasswords, invalidCsv } from './passwordExport'
import { addressSelection, fieldContent, pairableUsername, type FieldValues } from '../shared/formFields'
import { signInValues } from './httpChallenge'

type Access = {
  read(): unknown
  save(sealed: string): void
}
class InputError extends Error {}

function requireString(value: string, max: number, required = false) {
  if (typeof value !== 'string' || value.length > max || (required && !value))
    throw new InputError('Check the required fields.')
  return value
}
function sanitize(entry: SavedEntry): SavedEntry {
  const id = requireString(entry.id, 64) || randomUUID()
  if (entry.kind === 'passwords') {
    const site = loginOrigin(requireString(entry.site, 2048))
    if (!site) throw new InputError('Enter a site that uses HTTPS.')
    return {
      id,
      kind: entry.kind,
      site,
      username: requireString(entry.username, 512),
      password: requireString(entry.password, 2048, true),
      note: requireString(entry.note, 2048),
    }
  }
  if (entry.kind === 'addresses') {
    const fields = normalizeAddress(entry.fields)
    if (!fields) throw new InputError('Enter an address, name or contact detail.')
    return { kind: entry.kind, id, fields }
  }
  if (entry.kind !== 'cards') throw new InputError('Choose a type of entry.')
  const number = cardNumber(requireString(entry.number, 32))
  if (!number) throw new InputError('Check the card number.')
  if (!currentCard(entry)) throw new InputError('Check the expiration date.')
  // Only the listed fields can reach the storage layer. There is no CVC.
  return {
    id,
    kind: entry.kind,
    name: requireString(entry.name, 128).trim(),
    nickname: requireString(entry.nickname, 64).trim(),
    number,
    year: entry.year,
    month: entry.month,
  }
}

// CSV exports do not identify HTTP realms. Offer only an exact HTTPS
// origin and never infer an account from the challenge or the form URL.
function signInMatch(origin: string, entry: SavedEntry) {
  if (
    entry.kind === 'passwords' &&
    entry.site === origin &&
    loginOrigin(origin) === origin &&
    !/[\p{Cc}\p{Bidi_Control}]/u.test(entry.username)
  )
    return signInValues(entry.username, entry.password)
  return
}

function summary(entry: SavedEntry): EntryDescription {
  const { id, kind } = entry
  if (entry.kind === 'addresses') return { id, kind, ...addressLabel(entry.fields) }
  return entry.kind === 'passwords'
    ? { id, kind, title: new URL(entry.site).host, subtitle: entry.username }
    : {
        id,
        kind,
        title: (entry.nickname || cardName(entry.number)) + '  •••• ' + entry.number.slice(-4),
        subtitle: 'Expires ' + String(entry.month).padStart(2, '0') + '/' + entry.year,
      }
}

const maximum = 4 * 1024 * 1024
const passwordHelp = 'Use at least 12 characters for this Profile’s passphrase.'
const unable = 'Couldn’t unlock this Profile. Check the passphrase and try again.'
const failed = 'Couldn’t save your changes. Check the available space and try again.'

// Format 1 = version | salt (16 bytes) | nonce (12) | authentication tag (16) | ciphertext.
// scrypt parameters are fixed by version, never selected by the stored input.
// Bind the entire encrypted collection to both the format and its Profile.
function derive(phrase: string, salt: Buffer) {
  if (typeof phrase !== 'string' || phrase.length < 12 || phrase.length > 1024)
    throw new InputError(passwordHelp)
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(phrase, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    )
  })
}
function unpack(encoded: unknown) {
  if (typeof encoded !== 'string' || encoded.length > 6 * 1024 * 1024) throw new InputError(unable)
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length < 47 || bytes[0] !== 1 || bytes.toString('base64') !== encoded)
    throw new InputError(unable)
  return {
    salt: bytes.subarray(1, 17),
    nonce: bytes.subarray(17, 29),
    tag: bytes.subarray(29, 45),
    encrypted: bytes.subarray(45),
  }
}

export class Vault {
  private key?: Buffer
  private current?: string
  private pending?: {
    type: 'importPasswords' | 'importAddresses'
    id: string
    base: string
    sealed: string
    count: number
  }
  private generation = 0
  private busy = false
  private readonly context: Buffer

  constructor(
    profileId: string,
    private disk: Access,
    private destination?: ManagerDestination,
  ) {
    this.context = Buffer.from('Arc Rebuilt / local data / v1 / ' + profileId)
  }

  private read(key: Buffer, encoded: unknown): SavedEntry[] {
    const { nonce, tag, encrypted } = unpack(encoded)
    const decoder = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 })
    decoder.setAAD(this.context)
    decoder.setAuthTag(tag)
    const bytes = decoder.update(encrypted)
    try {
      decoder.final()
      const entries: unknown = JSON.parse(bytes.toString('utf8'))
      if (!Array.isArray(entries)) throw new InputError(unable)
      return entries
    } catch {
      throw new InputError(unable)
    } finally {
      bytes.fill(0)
    }
  }

  private save(entries: SavedEntry[], key: Buffer, salt: Buffer) {
    const sealed = this.seal(entries, key, salt)
    this.disk.save(sealed)
    this.current = sealed
  }

  private seal(entries: SavedEntry[], key: Buffer, salt: Buffer) {
    const nonce = randomBytes(12)
    const encoder = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 })
    encoder.setAAD(this.context)
    const clear = Buffer.from(JSON.stringify(entries))
    try {
      if (clear.length > maximum)
        throw new InputError('This Profile is full. Remove an entry and try again.')
      const encrypted = Buffer.concat([encoder.update(clear), encoder.final()])
      const sealed = Buffer.concat([
        Buffer.from([1]),
        salt,
        nonce,
        encoder.getAuthTag(),
        encrypted,
      ]).toString('base64')
      return sealed
    } finally {
      clear.fill(0)
    }
  }

  // Only an authenticated, non-fill Password Manager can stage a CSV.
  // Keep the exact reviewed candidate encrypted in memory until confirmation.
  previewPasswords(bytes: Buffer) {
    return this.previewImport(bytes)
  }
  previewAddresses(path: string) {
    return this.previewImport(path)
  }
  private previewImport(input: string | Buffer): ManagerView {
    this.pending = undefined
    try {
      if (
        this.busy ||
        this.destination ||
        !this.key ||
        !this.current ||
        this.disk.read() !== this.current
      )
        return this.status('Unlock this Profile before importing.')
      const entries = this.read(this.key, this.current)
      const { review, additions } =
        typeof input === 'string' ? prepareAddresses(input, entries) : preparePasswords(input, entries)
      if (review.ready) {
        const sealed = this.seal([...entries, ...additions], this.key, unpack(this.current).salt)
        this.pending = {
          type: typeof input === 'string' ? 'importAddresses' : 'importPasswords',
          id: review.id,
          base: this.current,
          sealed,
          count: review.ready,
        }
      }
      return { ...this.status(), review }
    } catch (error) {
      return this.status(
        error instanceof InputError
          ? error.message
          : typeof input === 'string'
            ? invalidAddressFile
            : invalidCsv,
      )
    } finally {
      if (typeof input !== 'string') input.fill(0)
    }
  }

  lock() {
    this.pending = undefined
    this.generation++
    this.key?.fill(0)
    this.key = undefined
    this.current = undefined
  }

  private status(error?: string): ManagerView {
    try {
      const encoded = this.disk.read()
      if (encoded !== undefined && encoded === this.current && this.key) {
        const items = this.read(this.key, encoded)
          .filter((item) => {
            const dest = this.destination
            if (!dest) return true
            return dest.field === 'http' ? !!signInMatch(dest.origin, item) : !!fieldContent(dest, item)
          })
          .map((item) => {
            const info = summary(item)
            const dest = this.destination
            if (
              item.kind === 'addresses' &&
              dest &&
              dest.field !== 'http' &&
              addressSelection(dest.field, dest.offerAddress)
            ) {
              info.availableFields = dest.offerAddress.filter(
                (field) => !!fieldContent({ origin: dest.origin, field }, item),
              )
            }
            return info
          })
        return { status: 'unlocked', items, error }
      }
      if (this.key) this.lock()
      return { status: encoded === undefined ? 'empty' : 'locked', items: [], error }
    } catch {
      this.lock()
      return { status: 'locked', items: [], error: unable }
    }
  }

  private async authenticate(op: 'create' | 'unlock' | 'change', phrase: string, current?: string) {
    const turn = this.generation
    const stored = this.disk.read()
    const creating = op === 'create'
    if (creating !== (stored === undefined)) throw new InputError('Reopen the manager and try again.')
    if (op === 'change' && !this.key) throw new InputError(unable)
    const salt = creating ? randomBytes(16) : unpack(stored).salt
    const verify = () => {
      if (turn !== this.generation || this.disk.read() !== stored)
        throw new InputError('This window locked. Please try again.')
    }
    let candidate: Buffer | undefined
    try {
      candidate = await derive(op === 'change' ? (current ?? '') : phrase, salt)
      verify()
      if (creating) {
        this.save([], candidate, salt)
      } else {
        const previous = this.read(candidate, stored)
        if (op === 'change') {
          candidate.fill(0)
          const newSalt = randomBytes(16)
          candidate = await derive(phrase, newSalt)
          verify()
          this.save(previous, candidate, newSalt)
        } else {
          this.current = stored as string
        }
      }
      this.key?.fill(0)
      this.key = candidate
      candidate = undefined
    } finally {
      candidate?.fill(0)
    }
  }

  private selected(id: string) {
    if (!this.destination || !this.current || !this.key || this.disk.read() !== this.current) return
    return this.read(this.key, this.current).find((e) => e.id === id)
  }

  selectedFields(
    id: string,
    includeUsername = false,
    includeAddress?: AddressInput[],
  ): FieldValues | undefined {
    const dest = this.destination
    if (!dest || dest.field === 'http') return
    const match = this.selected(id)
    if (!match) return
    const value = fieldContent(dest, match)
    if (!value) return
    if (includeAddress !== undefined) {
      if (
        includeUsername !== false ||
        match.kind !== 'addresses' ||
        !addressSelection(dest.field, dest.offerAddress) ||
        !addressSelection(dest.field, includeAddress)
      )
        return
      const address: NonNullable<FieldValues['address']> = {}
      for (const field of includeAddress) {
        if (!dest.offerAddress.includes(field)) return
        const part = fieldContent({ origin: dest.origin, field }, match)
        if (!part) return
        address[field] = part
      }
      return { value, address }
    }
    if (includeUsername === false) return { value }
    if (
      includeUsername === true &&
      dest.field === 'password' &&
      dest.offerUsername === true &&
      match.kind === 'passwords' &&
      pairableUsername(match.username)
    )
      return { value, username: match.username }
    return
  }

  selectedSignIn(id: string) {
    if (this.destination?.field !== 'http') return
    const match = this.selected(id)
    return match && signInMatch(this.destination.origin, match)
  }

  async request(command: ManagerRequest): Promise<ManagerView> {
    if (command?.op === 'cancelImport') {
      this.pending = undefined
      return this.status()
    }
    if (command?.op === 'lock') this.lock()
    if (command?.op === 'state' || command?.op === 'lock') return this.status()
    if (this.destination && command?.op !== 'unlock') return this.status('Choose a matching entry.')
    if (this.busy) return this.status('Please wait for the previous request.')
    this.busy = true
    try {
      const pending = this.pending
      this.pending = undefined
      if (command.op === 'importPasswords' || command.op === 'importAddresses') {
        if (
          !pending ||
          pending.type !== command.op ||
          !this.key ||
          pending.id !== command.id ||
          pending.base !== this.current ||
          this.disk.read() !== pending.base
        )
          throw new InputError('The preview expired. Choose the file again.')
        this.disk.save(pending.sealed)
        this.current = pending.sealed
        return { ...this.status(), imported: pending.count }
      }
      if (command.op === 'create' || command.op === 'unlock' || command.op === 'change') {
        await this.authenticate(
          command.op,
          command.phrase,
          command.op === 'change' ? command.current : undefined,
        )
        return this.status()
      }
      if (!this.key || !this.current || this.disk.read() !== this.current) return this.status(unable)
      const entries = this.read(this.key, this.current)
      if (command.op === 'edit' || command.op === 'remove') {
        const at = entries.findIndex((e) => e.id === command.id)
        if (at < 0) throw new InputError('This entry is no longer available.')
        if (command.op === 'edit') return { ...this.status(), entry: entries[at] }
        entries.splice(at, 1)
      } else if (command.op === 'save') {
        const item = sanitize(command.entry)
        const at = entries.findIndex((e) => e.id === item.id)
        if (command.entry.id && (at < 0 || entries[at].kind !== item.kind))
          throw new InputError('This entry is no longer available.')
        const repeated = entries.some(
          (e) =>
            e.id !== item.id &&
            (item.kind === 'passwords'
              ? e.kind === 'passwords' && e.site === item.site && e.username === item.username
              : item.kind === 'addresses'
                ? e.kind === 'addresses' && JSON.stringify(item.fields) === JSON.stringify(e.fields)
                : e.kind === 'cards' && e.number === item.number),
        )
        if (repeated) throw new InputError('This entry is already saved. Edit the existing one instead.')
        if (at < 0) entries.push(item)
        else entries[at] = item
      } else return this.status('Choose an action.')
      this.save(entries, this.key, unpack(this.current).salt)
      return this.status()
    } catch (error) {
      return this.status(error instanceof InputError ? error.message : failed)
    } finally {
      this.busy = false
    }
  }
}
