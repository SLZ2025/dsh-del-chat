/**
 * The Client follows DSH's active locale instead of sniffing navigator.language
 * once at module load. Runs the real client bundle against a fake ModuleLoader,
 * React and DSH locale registry, then switches language after the menu was
 * registered and while a dialog is open.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(root, 'client.js'), 'utf8')

let definition
globalThis.window = {
  __ModuleLoader__: { load(def) { definition = def } },
  addEventListener() {},
  removeEventListener() {},
}
globalThis.document = {
  createElement() { return { setAttribute() {}, remove() {}, textContent: '' } },
  head: { appendChild() {} },
}
new Function(source)()

const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children }
  },
  useState(initial) { return [initial, () => {}] },
  useEffect() {},
  useRef(value) { return { current: value } },
}

const plugin = definition.factory((id) => {
  if (id === 'react') return React
  throw new Error(`unexpected require: ${id}`)
})
assert.ok(plugin.inject.includes('locale'), 'the Client must inject DSH locale')

function createLocale() {
  const dicts = {}
  const listeners = new Set()
  let active = 'zh'
  let revision = 0
  const bump = () => {
    revision += 1
    for (const listener of listeners) listener()
  }
  const lookup = (ns, key, locale) => {
    const chain = locale === 'zh' ? ['zh', 'en'] : ['en']
    for (const id of chain) {
      const dict = dicts[ns] && dicts[ns][id]
      if (dict && typeof dict[key] === 'string') return dict[key]
    }
    return key
  }
  return {
    getSnapshot: () => ({ active, revision }),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    setActive(id) { active = id; bump() },
    register(ns, locales, single) {
      const maps = typeof locales === 'string' ? { [locales]: single } : locales
      for (const [id, dict] of Object.entries(maps)) {
        for (const [key, value] of Object.entries(dict)) {
          assert.equal(typeof value, 'string', `dictionary value must be a string: ${ns}.${id}.${key}`)
        }
      }
      dicts[ns] = { ...dicts[ns], ...maps }
      bump()
      return () => { delete dicts[ns]; bump() }
    },
    bind(ns) {
      return (key, params = {}) => {
        let text = lookup(ns, key, active)
        for (const [name, value] of Object.entries(params)) text = text.replaceAll(`{${name}}`, String(value))
        return text
      }
    },
  }
}

const locale = createLocale()
const menus = []
const slots = []
const refreshed = []
let fetchImpl = () => new Promise(() => {})
globalThis.fetch = (...args) => fetchImpl(...args)

plugin.apply({
  locale,
  effect(fn) { fn() },
  sessions: { refresh: () => { refreshed.push(1) } },
  workspaces: {
    list: {
      getSnapshot: () => ({ archivedSessionIds: new Set(['session-abc']) }),
      subscribe: () => () => {},
    },
  },
  slots: {
    inject(_name, register) { return register() },
    register(options, component) {
      slots.push({ options, component })
      return () => {}
    },
  },
  contextMenus: {
    register(def) {
      menus.push(def)
      return () => {}
    },
  },
})

const menu = menus.find(item => item.id === 'dsh-del-chat.delete')
assert.ok(menu, 'the Session menu item must be registered')
assert.ok(menu.observe().includes(locale), 'menu must observe the locale service')

const item = menu.resolve({ sessionId: 'session-abc' })[0]
assert.equal(item.label, '删除归档')
locale.setActive('en')
assert.equal(menu.resolve({ sessionId: 'session-abc' })[0].label, 'Delete archive')
locale.setActive('zh')

const overlay = slots.find(entry => entry.options.name === 'shell.overlay')
assert.equal(overlay.options.locale, 'dsh-del-chat', 'overlay must declare its locale namespace')

const textOf = (node) => {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.children ?? [])
}
const render = () => textOf(overlay.component({ t: locale.bind('dsh-del-chat') }))
const tick = () => new Promise(resolveTick => setTimeout(resolveTick, 0))
const fact = { archived: true, exists: true, bytes: 2048, projCache: true, sessionId: 'session-abc' }
const jsonHeaders = () => new Map([['content-type', 'application/json']])

item.run()
assert.match(render(), /正在检查该会话/)
locale.setActive('en')
assert.match(render(), /Inspecting this Session/)
assert.match(render(), /Delete archive/)

fetchImpl = async () => ({ ok: true, status: 200, headers: jsonHeaders(), json: async () => fact })
locale.setActive('zh')
item.run()
await tick()
assert.match(render(), /将永久删除该会话的日志与投影缓存/)
assert.match(render(), /日志占用/)
locale.setActive('en')
assert.match(render(), /Permanently deletes the Session log/)
assert.match(render(), /Log size/)

locale.setActive('zh')
const confirmButton = (node) => {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = confirmButton(child)
      if (found) return found
    }
    return null
  }
  if (node.type === 'button' && String(node.props.className ?? '').includes('ddc-button-danger')) return node
  for (const child of node.children ?? []) {
    const found = confirmButton(child)
    if (found) return found
  }
  return null
}
fetchImpl = async () => ({ ok: false, status: 409, headers: jsonHeaders(), json: async () => ({ error: 'not-archived' }) })
confirmButton(overlay.component({ t: locale.bind('dsh-del-chat') })).props.onClick()
await tick()
assert.match(render(), /只有已归档的会话才能彻底删除/)
locale.setActive('en')
assert.match(render(), /Only archived Sessions can be deleted permanently/)
locale.setActive('zh')
assert.match(render(), /只有已归档的会话才能彻底删除/)

assert.equal(refreshed.length, 0, 'a failed purge must not refresh the catalog')
const client = source
assert.ok(!client.includes('navigator.language'), 'locale must not be sniffed from navigator.language')

console.log('client-locale: menu, dialog and errors follow DSH locale switches')
