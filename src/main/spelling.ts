import { dialog } from 'electron'
import { setImmediate } from 'node:timers/promises'
import type { SpellingAction, SpellingResult } from '../shared/spelling'
import type { WindowContext } from './windows'
import type { SpellingRead, SpellingSource } from './arcSwitch/spellingWorker'
import { SwitchError, label } from './arcSwitch/files'
import { validWord } from './arcSwitch/spelling'
import { importPreview } from './importPreview'
import { profileSession } from './sessions'

const previews = importPreview<SpellingRead, SpellingSource>(
  'spelling-import',
  'Choose your dictionary again.',
)
const busy = new WeakSet<WindowContext>()
const cancelled: SpellingResult = { stage: 'cancelled' }
const expired = 'This preview expired. Choose your dictionary again.'

export async function spelling(
  ctx: WindowContext,
  action: SpellingAction,
  source: (
    ctx: WindowContext,
    ticket: string,
    id: string,
  ) => { root: string; directory: string } | undefined,
): Promise<SpellingResult> {
  const { window, store } = ctx
  if (ctx.options.mode !== 'browser' || store !== ctx.shared || window.isDestroyed())
    return { stage: 'error', message: 'Use a regular window to edit your dictionary.' }
  if (action.op === 'cancel') {
    if (typeof action.ticket === 'string') previews.cancel(ctx, action.ticket)
    return cancelled
  }
  const { profileId } = action
  const destination = () => store.data.profiles.find((p) => p.id === profileId)
  const profile = destination()?.name
  if (!profile) return { stage: 'error', message: 'Choose a current Profile.' }
  const current = () => !window.isDestroyed() && destination()?.name === profile
  if (action.op !== 'list' && (busy.has(ctx) || !window.isFocused()))
    return { stage: 'error', message: 'Return to this browser window and try again.' }
  if (action.op !== 'list') busy.add(ctx)
  try {
    const session = profileSession(ctx, profileId)
    const list = async () => {
      const result = await session.listWordsInSpellCheckerDictionary()
      if (!current()) throw new SwitchError('This Profile changed. Try again.')
      return result.filter(validWord)
    }
    const names = async () => new Set((await list()).map((word) => word.normalize('NFC')))
    if (action.op === 'list') return { stage: 'list', words: await list() }
    if (action.op === 'choose') {
      previews.cancel(ctx)
      const location = action.reportId ? source(ctx, action.reportId, profileId) : undefined
      let record = location && (await previews.read(ctx, { ...location, profileId, profile }))
      if (!record || 'missing' in record.plan) {
        if (record) previews.cancel(ctx, record.ticket)
        if (!current()) return cancelled
        const { canceled, filePaths } = await dialog.showOpenDialog(window, {
          title: 'Import Learned Words',
          message:
            'Choose Custom Dictionary.txt in your Arc Profile folder or a backup. Review the words before adding them.',
          buttonLabel: 'Review Words',
          properties: ['openFile', 'noResolveAliases'],
          filters: [{ name: 'Custom Dictionary', extensions: ['txt', 'backup'] }],
        })
        if (canceled || !filePaths[0] || !current()) return cancelled
        record = await previews.read(ctx, { path: filePaths[0], profileId, profile })
      }
      const { ticket, plan } = record
      if ('error' in plan || 'missing' in plan) {
        previews.cancel(ctx, ticket)
        throw new SwitchError('error' in plan ? plan.error : 'Choose a dictionary file.')
      }
      const known = await names()
      if (previews.find(ctx, ticket)?.plan !== plan) return cancelled
      const count = plan.words.length
      plan.words = plan.words.filter((word) => !known.has(word.normalize('NFC')))
      return { stage: 'preview', preview: { ...plan, ticket, already: count - plan.words.length } }
    }

    async function confirm(message: string, button: string, sample: string) {
      const system =
        process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : ''
      const notice = system
        ? system + ' also changes the system dictionary. Other apps can be affected.'
        : 'This changes the spelling dictionary for this Profile.'
      const result = await dialog.showMessageBox(window, {
        type: 'question',
        message,
        detail: sample + '\n\n' + notice,
        buttons: ['Cancel', button],
        cancelId: 0,
        defaultId: 0,
        noLink: true,
      })
      return result.response === 1 && current()
    }
    if (action.op === 'save') {
      const { ticket, indices } = action
      const plan = previews.find(ctx, ticket)?.plan
      if (!plan || !('words' in plan) || plan.profileId !== profileId || plan.profile !== profile)
        throw new SwitchError(expired)
      if (
        !Array.isArray(indices) ||
        !indices.length ||
        indices.length > plan.words.length ||
        new Set(indices).size !== indices.length ||
        indices.some((i) => !Number.isInteger(i) || i < 0 || i >= plan.words.length)
      )
        throw new SwitchError('Check the words you want to add.')
      const words = indices.map((i) => plan.words[i])
      const count = words.length + (words.length === 1 ? ' word' : ' words')
      const sample = words.slice(0, 4).join(', ') + (words.length > 4 ? '…' : '')
      if (
        !(await confirm(
          'Add ' + count + ' to “' + label(profile) + '”?',
          words.length === 1 ? 'Add Word' : 'Add Words',
          sample,
        ))
      )
        return cancelled
      const known = await names()
      if (previews.find(ctx, ticket)?.plan !== plan) throw new SwitchError(expired)
      previews.cancel(ctx, ticket)
      let added = 0,
        already = 0
      for (const [i, word] of words.entries()) {
        // Chromium persists each individual addition. Keep desktop input
        // responsive during a large selection and stop on a Profile change.
        if (i && i % 24 === 0) await setImmediate()
        if (!current()) break
        if (known.has(word.normalize('NFC'))) already++
        else if (session.addWordToSpellCheckerDictionary(word)) added++
      }
      return { stage: 'done', added, already, failed: words.length - added - already }
    }
    if (action.op !== 'add' && action.op !== 'remove') return cancelled
    const { word } = action
    if (!validWord(word)) throw new SwitchError('Enter one word of up to 99 UTF-8 bytes.')
    const adding = action.op === 'add'
    const exists = async () =>
      adding ? (await names()).has(word.normalize('NFC')) : (await list()).includes(word)
    if ((await exists()) === adding)
      throw new SwitchError(
        adding ? 'This word is already in your dictionary.' : 'This word was already removed.',
      )
    const message = (adding ? 'Add this word to “' : 'Remove this word from “') + label(profile) + '”?'
    if (!(await confirm(message, adding ? 'Add Word' : 'Remove Word', word))) return cancelled
    if ((await exists()) !== adding) {
      const ok = adding
        ? session.addWordToSpellCheckerDictionary(word)
        : session.removeWordFromSpellCheckerDictionary(word)
      if (!ok) throw new SwitchError('Couldn’t change this word. Try again.')
    }
    return { stage: 'list', words: await list() }
  } catch (error) {
    return {
      stage: 'error',
      message:
        error instanceof SwitchError
          ? error.message
          : 'Couldn’t read or change the spelling dictionary. Try again.',
    }
  } finally {
    if (action.op !== 'list') busy.delete(ctx)
  }
}
