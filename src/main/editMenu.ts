import { Menu, type MenuItemConstructorOptions as Entry } from 'electron'
import { appKit } from './appKit'

// Each menu needs a fresh tree. AppKit sends both commands to the
// current responder, without handing the selection to a speech provider.
export function macSpeech(): Entry {
  return {
    label: 'Speech',
    submenu: [
      { label: 'Start Speaking', role: 'startSpeaking' },
      { label: 'Stop Speaking', role: 'stopSpeaking' },
    ],
  }
}

// The Mac editor decides which actions to enable. Native menu items use
// the first responder directly. A developer build without the AppKit
// helper can still dispatch standard Cocoa actions from the callback.
export function macEditing(toggleSpelling: () => void): Entry[] {
  const divider: Entry = { type: 'separator' }
  const responder = (label: string, action: string, accelerator?: string): Entry => ({
    label,
    accelerator,
    click: () => Menu.sendActionToFirstResponder(action + ':'),
  })
  return [
    {
      label: 'Spelling and Grammar',
      submenu: [
        responder('Show Spelling and Grammar', 'showGuessPanel', 'Command+Shift+;'),
        responder('Check Document Now', 'checkSpelling', 'Command+;'),
        divider,
        {
          id: 'spellcheck',
          label: 'Check Spelling While Typing',
          type: 'checkbox',
          click: toggleSpelling,
        },
        responder('Check Grammar With Spelling', 'toggleGrammarChecking'),
        responder('Correct Spelling Automatically', 'toggleAutomaticSpellingCorrection'),
      ],
    },
    {
      label: 'Substitutions',
      submenu: [
        { label: 'Show Substitutions', role: 'showSubstitutions' },
        divider,
        responder('Smart Copy/Paste', 'toggleSmartInsertDelete'),
        { label: 'Smart Quotes', role: 'toggleSmartQuotes' },
        { label: 'Smart Dashes', role: 'toggleSmartDashes' },
        responder('Smart Links', 'toggleAutomaticLinkDetection'),
        responder('Data Detectors', 'toggleAutomaticDataDetection'),
        { label: 'Text Replacement', role: 'toggleTextReplacement' },
      ],
    },
    {
      label: 'Transformations',
      submenu: [
        responder('Make Upper Case', 'uppercaseWord'),
        responder('Make Lower Case', 'lowercaseWord'),
        responder('Capitalize', 'capitalizeWord'),
      ],
    },
    macSpeech(),
    {
      label: 'Format',
      submenu: [
        {
          label: 'Font',
          submenu: [
            { label: 'Bold', accelerator: 'Command+B', enabled: !!appKit },
            { label: 'Italic', accelerator: 'Command+I', enabled: !!appKit },
            responder('Underline', 'underline', 'Command+U'),
          ],
        },
      ],
    },
  ]
}
