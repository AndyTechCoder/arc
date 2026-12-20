import { createRoot } from 'react-dom/client'
import type { TaskClient } from '../../shared/tasks'
import { TaskTable } from './TaskTable'
import './window.css'

declare global {
  interface Window {
    taskPanel: { request: TaskClient; onSelect: (callback: () => void) => () => void }
  }
}
// Handle close in the utility itself if the platform doesn't dispatch
// a menu accelerator while the search field or table has focus.
window.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'w') {
    event.preventDefault()
    window.close()
  }
})
createRoot(document.getElementById('tasks')!).render(
  <TaskTable client={window.taskPanel.request} onSelect={window.taskPanel.onSelect} />,
)
