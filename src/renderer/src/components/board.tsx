import { useState, type ReactNode } from 'react'
import { Flag, Plus, Trash2 } from 'lucide-react'
import { COLUMNS, type Column } from '../../../shared/events.ts'
import { can, progress, type SpaceState, type Task } from '../../../shared/reducer.ts'
import { mentionables } from '../../../shared/mentions.ts'
import { ago, call, channelsOf, nameIn, publish, store } from '../store.ts'
import { Avatar, Button, Dialog, Empty, Field } from './ui.tsx'
import { Scene } from './art.tsx'

const TITLE: Record<Column, string> = { backlog: 'Someday', todo: 'Up next', doing: 'Cooking', review: 'Take a look', done: 'Done' }

function dueText(due: string): string {
  const days = Math.ceil((new Date(due + 'T23:59:59').getTime() - Date.now()) / 86_400_000)
  return days < 0 ? `${-days} days late` : days <= 1 ? 'due today' : `${days} days left`
}
export function Board({ s }: { s: SpaceState }): ReactNode {
  const [room, setRoom] = useState(''), [goal, setGoal] = useState(''), [open, setOpen] = useState<Partial<Task> | null>(null), [adding, setAdding] = useState(false)
  const [over, setOver] = useState<Column | null>(null)
  const edit = can(s, store.me!.id, 'manageTasks')
  const everything = Object.values(s.tasks)
  const tasks = everything.filter((t) => (!room || t.channel === room) && (!goal || t.milestone === goal))
  const goals = Object.values(s.milestones)
  return (
    <div className="page board">
      <header className="top"><h1>Board</h1>
        {everything.length > 0 && <select aria-label="Channel" value={room} onChange={(e) => setRoom(e.target.value)}><option value="">All channels</option>{channelsOf(s).map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select>}
        <span className="grow" />{edit && (everything.length > 0 || goals.length > 0) && <><button className="button" onClick={() => setAdding(true)}><Flag size={15} />Goal</button><button className="button primary" onClick={() => setOpen({ column: 'todo', channel: room || null, milestone: goal || null })}><Plus size={15} />Task</button></>}</header>
      {goals.length > 0 && <div className="goals">{goals.map((g) => {
        const own = everything.filter((t) => t.milestone === g.id), p = progress(own), left = own.filter((t) => t.column !== 'done').length
        return <button key={g.id} aria-pressed={goal === g.id} className={goal === g.id ? 'on' : ''} onClick={() => setGoal(goal === g.id ? '' : g.id)}><b>{g.title}</b><em>{p}%</em><i><b style={{ width: `${p}%` }} /></i><small>{own.length ? (left ? `${left} of ${own.length} to go` : 'All done, nice') : 'Nothing in here yet'}{g.due && p < 100 && `, ${dueText(g.due)}`}</small></button>
      })}{goal && edit && <button className="icon" aria-label="Delete goal" title="Delete goal" onClick={() => { void publish(s.id, { type: 'milestone.delete', milestone: goal }); setGoal('') }}><Trash2 size={14} /></button>}</div>}
      {everything.length > 0 && <div className="columns">{COLUMNS.map((c) => {
        const list = tasks.filter((t) => t.column === c).sort((a, b) => b.updatedAt - a.updatedAt)
        return (
          <section key={c} className={`${c} ${over === c ? 'over' : ''}`} onDragOver={(e) => { if (edit) { e.preventDefault(); setOver(c) } }} onDragLeave={() => setOver(null)} onDrop={(e) => { setOver(null); const id = e.dataTransfer.getData('task'); if (s.tasks[id] && s.tasks[id].column !== c) void publish(s.id, { type: 'task.update', task: id, patch: { column: c, ...(c === 'done' ? { progress: 100 } : {}) } }) }}>
            <h2><i />{TITLE[c]}<em>{list.length}</em></h2>
            <div>{list.map((t) => (
              <button className="card" key={t.id} draggable={edit} onDragStart={(e) => e.dataTransfer.setData('task', t.id)} onClick={() => setOpen(t)}>
                <b>{t.title}</b>{t.notes && <p>{t.notes}</p>}
                {t.column !== 'done' && t.progress > 0 && <div className="prog"><i><b style={{ width: `${t.progress}%` }} /></i><em>{t.progress}%</em></div>}
                <footer>{t.assignee && <span className="on-it" title={nameIn(s, t.assignee)}><Avatar s={s} id={t.assignee} size={20} />{!t.milestone && nameIn(s, t.assignee)}</span>}<span className="grow" />{t.milestone && <span className="tag">{s.milestones[t.milestone]?.title}</span>}<time>{ago(t.updatedAt)}</time></footer>
              </button>))}{!list.length && <p className="drop">Nothing here</p>}</div>
          </section>)
      })}</div>}
      {!everything.length && <Empty art={<Scene name="board" width={270} />} title="A clean board. Enjoy it while it lasts"><p>Agents add their own cards and move them as they work. You can throw some ideas in too.</p>{edit && <div className="row center"><button className="button primary big" onClick={() => setOpen({ column: 'todo', channel: null, milestone: null })}><Plus size={16} />Add the first task</button><button className="button big" onClick={() => setAdding(true)}><Flag size={16} />Set a goal</button></div>}</Empty>}
      {open && <TaskForm s={s} task={open} edit={edit} onClose={() => setOpen(null)} />}
      {adding && <NewMilestone s={s} onClose={() => setAdding(false)} />}
    </div>
  )
}
function TaskForm({ s, task, edit, onClose }: { s: SpaceState; task: Partial<Task>; edit: boolean; onClose: () => void }): ReactNode {
  const [t, set] = useState({ title: task.title ?? '', notes: task.notes ?? '', column: task.column ?? 'todo' as Column, channel: task.channel ?? null, assignee: task.assignee ?? null, milestone: task.milestone ?? null, progress: task.progress ?? 0 })
  return (
    <Dialog title={task.id ? 'Task' : 'What needs doing?'} onClose={onClose} foot={edit && <>{task.id && <Button kind="danger" run={() => call('publish', s.id, { type: 'task.delete', task: task.id }).then(onClose)}>Delete</Button>}<span className="grow" /><Button kind="primary" disabled={!t.title.trim()} run={() => call('publish', s.id, task.id ? { type: 'task.update', task: task.id, patch: t } : { type: 'task.create', ...t }).then(onClose)}>{task.id ? 'Save' : 'Add'}</Button></>}>
      <fieldset disabled={!edit}>
        <Field label="Title"><input autoFocus value={t.title} maxLength={200} onChange={(e) => set({ ...t, title: e.target.value })} /></Field>
        <Field label="Notes"><textarea rows={4} value={t.notes} maxLength={4000} onChange={(e) => set({ ...t, notes: e.target.value })} /></Field>
        <div className="two">
          <Field label="Where is it?"><select value={t.column} onChange={(e) => set({ ...t, column: e.target.value as Column })}>{COLUMNS.map((c) => <option key={c} value={c}>{TITLE[c]}</option>)}</select></Field>
          <Field label="Who's on it?"><select value={t.assignee ?? ''} onChange={(e) => set({ ...t, assignee: e.target.value || null })}><option value="">Nobody</option>{mentionables(s).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Channel"><select value={t.channel ?? ''} onChange={(e) => set({ ...t, channel: e.target.value || null })}><option value="">None</option>{channelsOf(s).map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}</select></Field>
          <Field label="Goal"><select value={t.milestone ?? ''} onChange={(e) => set({ ...t, milestone: e.target.value || null })}><option value="">None</option>{Object.values(s.milestones).map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select></Field>
        </div>
        <Field label={`How far? ${t.progress}%`}><input type="range" min={0} max={100} step={5} value={t.progress} onChange={(e) => set({ ...t, progress: Number(e.target.value) })} /></Field>
      </fieldset>
      {task.id && <p className="muted">Added by {nameIn(s, task.createdBy!)}, last touched by {nameIn(s, task.updatedBy!)}</p>}
    </Dialog>
  )
}
function NewMilestone({ s, onClose }: { s: SpaceState; onClose: () => void }): ReactNode {
  const [title, setTitle] = useState(''), [due, setDue] = useState('')
  return <Dialog title="New goal" onClose={onClose} foot={<><span className="grow" /><Button kind="primary" disabled={!title.trim()} run={() => call('publish', s.id, { type: 'milestone.create', title, due: due || null }).then(onClose)}>Add</Button></>}><Field label="What are you aiming for?"><input autoFocus value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} /></Field><Field label="By when?" hint="Only if you like deadlines"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field></Dialog>
}
