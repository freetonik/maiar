import { workspace } from './store.ts'

const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl '
const keys: [string, [string, string][]][] = [
  ['Move around', [['Drag, Space','Pan'],['Scroll, pinch','Zoom at the pointer'],['0','Fit everything'],['Double-click','Open a node'],['Arrow keys','Go to the next node'],['F','Focus on a path']]],
  ['Create', [['/','Prompt from the selection'],['N','Note'],[mod+'V','Paste text or an image'],['T','Terminal'],['Double-click canvas','Prompt right there'],['Drop files','Add them to the canvas']]],
  ['Organize', [['Shift-drag','Select an area'],['Shift-click','Add to the selection'],[mod+'A','Select everything'],[mod+'G','Group'],['Right-click canvas','Tidy up'],['Delete','Remove nodes'],[mod+'Z','Undo']]],
  ['Find', [[mod+'K','Search nodes, files and actions'],['Enter','Open the selected node'],['Esc','Step back'],['?','This guide']]],
]

export function Help() {
  return <div className="guide">
    <h2>Working in Maiar</h2>
    <div className="shortcuts">{keys.map(([title,rows]) => <section key={title}><h3>{title}</h3>
      <dl>{rows.map(([key,text]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{text}</dd></div>)}</dl></section>)}</div>
    <section><h3>How links work</h3>
      <ul className="linkKey">
        <li><svg width="46" height="12"><path className="thread" d="M1 6H38"/><path className="tip" d="M46,6 L37,1 Q39,6 37,11 Z"/></svg><span><b>Conversation</b> runs left to right. A follow-up includes every earlier message on its branch.</span></li>
        <li><svg width="46" height="12"><path className="context" d="M1 6H38"/><path className="tip context" d="M46,6 L37,1 Q39,6 37,11 Z"/></svg><span><b>Context</b> is extra material you attach. Drag the violet link on a draft to any node, image, note or file.</span></li>
        <li><svg width="46" height="12"><path className="lines" d="M1 6H38"/><path className="tip lines" d="M46,6 L37,1 Q39,6 37,11 Z"/></svg><span><b>Selected lines</b> from a diff replace the conversation. The agent sees only those lines.</span></li>
      </ul>
      <p>Select a node to trace what led to it. Point at a link to see what it carries. The chips on a draft list exactly what the agent receives. Use × to leave something out.</p></section>
    <section><h3>Notes and images</h3>
      <p>Double-click a note to edit it in place. Drag a corner to resize it, or open its menu for a color. Open an image to draw arrows, boxes and lines on it. Images you attach go to the agent as images, marks included. Codex, Claude and Pi can read them, Antigravity cannot.</p></section>
    <section><h3>Terminals</h3>
      <p>A terminal node runs your shell in the project folder and shows its latest output. Open it to type. <kbd>Esc</kbd> goes to the shell, <kbd>Shift+Esc</kbd> closes the window. The shell keeps running until you delete the node or stop Maiar. Attach the node to a prompt to send its last 200 lines.</p></section>
    <section><h3>Maps</h3>
      <p>Ask Codex or Claude how something works, or to draw a map. It places code and notes below its reply, joined by labelled arrows. Move the pieces, fold the group, or continue from one piece to ask about it. The code is a copy from when the map was drawn. Pi and Antigravity cannot draw maps.</p></section>
    <section><h3>Code and changes</h3>
      <p>Open <b>Files</b> or click a path in a reply to see the project tree next to one file. Click a file or use ↑ ↓ to switch. Tick files to use them in a prompt, or select lines to ask about them or pin them to the canvas. The branch button shows all uncommitted changes. <b>History</b> follows one file through every node that changed it.</p></section>
    <section><h3>Agents</h3>
      <p>Agents run with your CLI accounts in <code>{workspace.cwd}</code>. Up to five can run at once. <b>Explore</b> only reads. <b>Edit</b> can change files. Codex and Claude can also run commands such as tests there, each in its own sandbox. Claude’s commands can write only in this project and have no internet access. On a Mac they can reach other programs that listen on this computer. All branches share this checkout, so agents that edit at the same time can get in each other’s way, and their changes can’t be told apart. Stopping a run keeps the edits it already made. A finished reply shows how long it took and the tokens it used. Open it to see cached and thinking tokens and the commands it ran. Images a run makes appear under its reply, up to four. Other files are listed on the node. Click one to save a copy. Switching agents sends the branch text to the new provider.</p>
      <p><b>Pi missing?</b> Check <code>pi --offline --no-extensions --list-models</code> in the terminal that runs Maiar, then restart it. <b>Antigravity missing?</b> Run <code>agy login</code>, check <code>agy models</code> and restart.</p></section>
  </div>
}
