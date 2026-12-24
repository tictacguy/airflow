import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter/index.css'
import './styles.css'
import { App } from './App.tsx'
import { start } from './store.ts'
/** One broken view must not leave an empty window. */
class Guard extends Component<{ children: ReactNode }, { failed: string | null }> {
  state = { failed: null as string | null }
  static getDerivedStateFromError(e: Error): { failed: string } { return { failed: e.message } }
  render(): ReactNode {
    return this.state.failed === null ? this.props.children : <div className="empty"><h3>Oops, something broke in here</h3><p>{this.state.failed}</p><button className="button primary" onClick={() => location.reload()}>Try again</button></div>
  }
}
createRoot(document.getElementById('root')!).render(<Guard><App /></Guard>)
void start()
