/**
 * Client half of dsh-del-chat.
 *
 * Adds one item to the sidebar Session context menu — the menu that carries
 * "重命名 / 分叉会话 / 取消归档" — and a confirmation dialog that shows what
 * will actually be deleted before it asks the Host to delete it.
 *
 * The item only appears for a Session that is already archived: an archived
 * Session cannot be opened any more, so the header "…" menu can never reach it,
 * and a live Session must not be purged while something may still be writing.
 */
window.__ModuleLoader__.load({
  id: 'dsh-del-chat',
  factory(require) {
    const React = require('react');
    const { useEffect, useRef, useState } = React;
    const h = React.createElement;

    // Document-relative on purpose: both routes live on DSH's authenticated API
    // channel (`/api/dsh-del-chat/…`), so the browser sends its session cookie and
    // DSH's Connection layer admits the call before the plugin sees it.
    const ENDPOINT = 'api/dsh-del-chat/';

    // Dictionaries for DSH's locale registry (flat string maps). The active
    // locale is owned by DSH's language setting and can change at any time, so
    // no text is resolved once at module load.
    const MESSAGES = {
      zh: {
        action: '删除归档',
        title: '删除归档',
        loading: '正在检查该会话…',
        archivedRequired: '只有已归档的会话才能彻底删除。先在侧栏把它归档（Ctrl+Shift+A），再回来删。',
        missing: '这个会话的日志已经不在磁盘上了。',
        question: '将永久删除该会话的日志与投影缓存，此操作不可撤销。',
        attachmentNote: '附件是跨会话共享的内容寻址对象，不会被删除。',
        keepArchive: '删除后该会话的归档标记与工作区记录也会一并清除。',
        cancel: '取消',
        confirm: '永久删除',
        close: '关闭',
        working: '正在删除…',
        done: '已删除',
        doneWith: '已删除，释放 {size}。',
        failedWith: '删除失败: {message}',
        failedUnknown: '删除失败 (未知错误)',
        hostMissing:
          'Host 端插件还没加载，所以没有可调用的删除接口。请完全退出 DSH 再启动一次（刷新页面不够），然后重试。',
        unauthorized:
          '这个页面没有通过 DSH 的认证（401）。请从 `dsh web` 打印的带 token 链接重新打开 DSH 再试。',
        bytes: '日志占用',
        cache: '投影缓存',
        session: '会话',
        yes: '有',
        no: '无',
        'error.not-archived': '只有已归档的会话才能彻底删除。先在侧栏把它归档（Ctrl+Shift+A），再回来删。',
        'error.workspace-registry-unavailable': '工作区注册表不可用，无法确认归档状态。',
        'error.dsh-home-unknown': '无法确定 DSH 数据目录。',
        'error.invalid-session-id': '会话 id 无效。',
        'error.log-locked': '日志文件正被占用，请重启 DSH 后重试。',
        'error.delete-failed': '文件删除失败。',
      },
      en: {
        action: 'Delete archive',
        title: 'Delete archive',
        loading: 'Inspecting this Session…',
        archivedRequired: 'Only archived Sessions can be deleted permanently. Archive it in the sidebar first (Ctrl+Shift+A), then come back.',
        missing: 'This Session’s log is no longer on disk.',
        question: 'Permanently deletes the Session log and its projection cache. This cannot be undone.',
        attachmentNote: 'Attachments are content-addressed and shared between Sessions, so they are kept.',
        keepArchive: 'The archived mark and the Workspace record for this Session are cleared with it.',
        cancel: 'Cancel',
        confirm: 'Delete permanently',
        close: 'Close',
        working: 'Deleting…',
        done: 'Deleted',
        doneWith: 'Deleted, {size} freed.',
        failedWith: 'Delete failed: {message}',
        failedUnknown: 'Delete failed (unknown error)',
        hostMissing:
          'The Host half of this plugin is not loaded, so there is no delete route to call. Quit DSH completely and start it again (a page refresh is not enough), then retry.',
        unauthorized:
          'This page is not authenticated with DSH (401). Reopen DSH from the tokenized URL `dsh web` printed, then retry.',
        bytes: 'Log size',
        cache: 'Projection cache',
        session: 'Session',
        yes: 'yes',
        no: 'no',
        'error.not-archived': 'Only archived Sessions can be deleted permanently. Archive it in the sidebar first (Ctrl+Shift+A), then come back.',
        'error.workspace-registry-unavailable': 'The Workspace registry is unavailable, so the archived state cannot be checked.',
        'error.dsh-home-unknown': 'The DSH data directory could not be located.',
        'error.invalid-session-id': 'Invalid Session id.',
        'error.log-locked': 'The log is in use. Restart DSH and try again.',
        'error.delete-failed': 'The files could not be removed.',
      },
    };

    const ERROR_CODES = [
      'not-archived',
      'workspace-registry-unavailable',
      'dsh-home-unknown',
      'invalid-session-id',
      'log-locked',
      'delete-failed',
    ];

    const CSS = `
.ddc-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(8, 10, 14, 0.5);
  backdrop-filter: blur(1px);
}
.ddc-panel {
  box-sizing: border-box;
  width: min(420px, calc(100vw - 32px));
  padding: 18px 18px 14px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(140, 145, 155, 0.28));
  border-radius: 12px;
  background: var(--dsw-alias-bg-overlay, #1f2328);
  color: var(--dsw-alias-label-primary, #e6e8eb);
  box-shadow: 0 20px 48px rgba(0, 0, 0, 0.44);
  font-family: var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", sans-serif);
  font-size: 13px;
  line-height: 1.6;
}
.ddc-title {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 600;
}
.ddc-body { margin: 0 0 12px; color: var(--dsw-alias-label-secondary, #b6bac1); }
.ddc-facts {
  margin: 0 0 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #e6e8eb) 5%, transparent);
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 12px;
  font-size: 12px;
}
.ddc-facts dt { color: var(--dsw-alias-label-caption, #8b9099); }
.ddc-facts dd { margin: 0; }
.ddc-note { margin: 0 0 4px; font-size: 12px; color: var(--dsw-alias-label-caption, #8b9099); }
.ddc-error {
  margin: 0 0 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: color-mix(in srgb, #e5534b 16%, transparent);
  color: #ffb4ae;
  font-size: 12px;
}
.ddc-ok { color: #7ee2a8; }
.ddc-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.ddc-button {
  box-sizing: border-box;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(140, 145, 155, 0.28));
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.ddc-button:hover:not(:disabled) {
  background: color-mix(in srgb, var(--dsw-alias-label-primary, #e6e8eb) 8%, transparent);
}
.ddc-button:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary, #4d9dff);
  outline-offset: 1px;
}
.ddc-button:disabled { opacity: 0.5; cursor: default; }
.ddc-button-danger {
  border-color: transparent;
  background: #c93c37;
  color: #fff;
}
.ddc-button-danger:hover:not(:disabled) { background: #d94a45; }
`;

    function TrashIcon() {
      return h(
        'svg',
        { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('path', {
          d: 'M2.75 4.25h10.5M6.25 4.25V2.75h3.5v1.5M4.5 4.25l.55 8.1a1.1 1.1 0 0 0 1.1 1.02h3.7a1.1 1.1 0 0 0 1.1-1.02l.55-8.1M6.75 6.75v4M9.25 6.75v4',
          stroke: 'currentColor',
          'stroke-width': 1.15,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
      if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
      if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
      return `${bytes} B`;
    }

    async function readJson(response) {
      try {
        return await response.json();
      } catch {
        return null;
      }
    }

    /**
     * A missing Host half answers with the web shell's own 404 (HTML), not with a
     * plugin error body; that is a deployment problem, not a failed delete.
     */
    function routeMissing(response) {
      if (!response || response.status === 404) return true;
      const type = (response.headers && response.headers.get('content-type')) || '';
      return !type.includes('json');
    }

    /**
     * DSH's Connection layer refuses a request that is not an authenticated owner:
     * 401 when the browser has no valid session, 403 when the Peer is not the owner.
     */
    function unauthorized(response) {
      return Boolean(response) && (response.status === 401 || response.status === 403);
    }

    // Errors are stored as dictionary keys + params, never as rendered text, so
    // a language switch also retranslates an error already shown in the dialog.
    function failureInfo(response, payload) {
      if (routeMissing(response)) return { key: 'hostMissing' };
      if (unauthorized(response)) return { key: 'unauthorized' };
      const code = payload && typeof payload.error === 'string' ? payload.error : '';
      if (ERROR_CODES.includes(code)) return { key: `error.${code}` };
      if (payload && typeof payload.message === 'string' && payload.message) {
        return { key: 'failedWith', params: { message: payload.message } };
      }
      return { key: 'failedUnknown' };
    }

    function errorInfo(error) {
      if (error instanceof Error && error.message) {
        return { key: 'failedWith', params: { message: error.message } };
      }
      return { key: 'failedUnknown' };
    }

    /**
     * Small external store: the menu item only says "purge this session", the
     * overlay dialog renders whatever phase the store is in.
     */
    function createDialog(refreshCatalog) {
      const listeners = new Set();
      let state = { open: false, sessionId: null, phase: 'idle', facts: null, error: null, freed: 0 };
      const publish = () => {
        for (const listener of Array.from(listeners)) {
          try {
            listener();
          } catch {
            // A broken subscriber must not strand the dialog.
          }
        }
      };
      const set = (patch) => {
        state = { ...state, ...patch };
        publish();
      };

      const load = async (sessionId) => {
        try {
          const response = await fetch(`${ENDPOINT}status?sessionId=${encodeURIComponent(sessionId)}`, {
            headers: { accept: 'application/json' },
          });
          const payload = await readJson(response);
          if (!response.ok || payload === null) {
            if (state.sessionId === sessionId) {
              set({ phase: 'error', error: failureInfo(response, payload) });
            }
            return;
          }
          if (state.sessionId !== sessionId) return;
          set({ phase: 'ready', facts: payload, error: null });
        } catch (error) {
          if (state.sessionId === sessionId) set({ phase: 'error', error: errorInfo(error) });
        }
      };

      return {
        get: () => state,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        request(sessionId) {
          state = { open: true, sessionId, phase: 'loading', facts: null, error: null, freed: 0 };
          publish();
          void load(sessionId);
        },
        cancel() {
          if (state.phase === 'working') return;
          set({ open: false, phase: 'idle', facts: null, error: null, freed: 0 });
        },
        async confirm() {
          const sessionId = state.sessionId;
          if (!sessionId) return;
          set({ phase: 'working', error: null });
          try {
            const response = await fetch(`${ENDPOINT}purge`, {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify({ sessionId }),
            });
            const payload = await readJson(response);
            if (!response.ok) {
              if (state.sessionId === sessionId) set({ phase: 'error', error: failureInfo(response, payload) });
              return;
            }
            if (state.sessionId === sessionId) {
              set({ phase: 'done', freed: payload && Number.isFinite(payload.bytes) ? payload.bytes : 0 });
            }
            // The bytes are gone, and the Host already told every Client to drop the
            // row. Pull the catalog only when the Host also released the Session:
            // while it stays resident the catalog still lists it, and re-reading would
            // resurrect the ghost as an Ungrouped row on the next paint.
            const settled = payload === null || payload.settled !== false;
            if (settled) refreshCatalog();
          } catch (error) {
            if (state.sessionId === sessionId) set({ phase: 'error', error: errorInfo(error) });
          }
        },
      };
    }

    return {
      inject: ['slots', 'contextMenus', 'workspaces', 'sessions', 'locale'],
      apply(ctx) {
        // Registered once per plugin instance; disposing the effect removes the
        // dictionaries. `bind` reads the active locale on every call, so a
        // language switch takes effect without reloading the page.
        const t = ctx.locale.bind('dsh-del-chat');
        ctx.effect(() => ctx.locale.register('dsh-del-chat', MESSAGES), 'dsh-del-chat: dictionaries');

        ctx.effect(() => {
          const style = document.createElement('style');
          style.setAttribute('data-dsh-del-chat', '');
          style.textContent = CSS;
          document.head.appendChild(style);
          return () => {
            style.remove();
          };
        });

        ctx.slots.inject('contextMenu.icon', () =>
          ctx.slots.register({ name: 'contextMenu.icon', key: 'dsh-del-chat.trash' }, TrashIcon),
        );

        const refreshCatalog = () => {
          const sessions = ctx.sessions;
          if (sessions === undefined || typeof sessions.refresh !== 'function') return;
          try {
            void Promise.resolve(sessions.refresh()).catch(() => {});
          } catch {
            // A refused refresh leaves the stale row until the next reload.
          }
        };

        const dialog = createDialog(refreshCatalog);

        /**
         * Whether the delete item belongs in this menu at all.
         *
         * `'current'` means the Host says the Session is not archived, so the item
         * is hidden: a live Session is never purgeable, and an archived row is the
         * only place the action makes sense. A failed probe returns `'unknown'` so
         * the item still shows and the dialog can explain what went wrong.
         */
        const archivedNow = (sessionId) => {
          try {
            const snapshot = ctx.workspaces.list.getSnapshot();
            return Array.from(snapshot.archivedSessionIds ?? []).includes(sessionId);
          } catch {
            return true;
          }
        };

        ctx.effect(
          () =>
            ctx.contextMenus.register({
              id: 'dsh-del-chat.delete',
              target: 'session',
              order: 650,
              observe: () => [ctx.workspaces.list, ctx.locale],
              resolve: ({ sessionId }) => {
                if (!sessionId) return [];
                if (!archivedNow(sessionId)) return [];
                return [
                  {
                    id: 'delete',
                    label: t('action'),
                    icon: { key: 'dsh-del-chat.trash' },
                    danger: true,
                    separatorBefore: true,
                    run: () => {
                      dialog.request(sessionId);
                    },
                  },
                ];
              },
            }),
          'dsh-del-chat: Session menu',
        );

        // The slot is registered with `locale: 'dsh-del-chat'`, so the renderer
        // hands us a fresh `t` whenever the active locale changes. The `t`
        // closure from apply() is only a fallback for direct renders (tests).
        function DialogHost({ t: seat } = {}) {
          const say = typeof seat === 'function' ? seat : t;
          const [state, setState] = useState(dialog.get());
          const cancelRef = useRef(null);
          const confirmRef = useRef(null);

          useEffect(() => dialog.subscribe(() => setState(dialog.get())), []);

          useEffect(() => {
            if (!state.open) return undefined;
            const onKey = (event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                dialog.cancel();
              }
            };
            window.addEventListener('keydown', onKey, true);
            const target = state.phase === 'ready' ? cancelRef.current : confirmRef.current;
            if (target && typeof target.focus === 'function') target.focus();
            return () => window.removeEventListener('keydown', onKey, true);
          }, [state.open, state.phase]);

          if (!state.open) return null;

          const facts = state.facts;
          const ready = state.phase === 'ready';
          const busy = state.phase === 'working';
          const done = state.phase === 'done';
          const shortId = typeof state.sessionId === 'string' ? state.sessionId.slice(0, 20) : '';

          const body = [];
          if (state.phase === 'loading') {
            body.push(h('p', { key: 'loading', className: 'ddc-body' }, say('loading')));
          } else if (done) {
            body.push(
              h('p', { key: 'done', className: 'ddc-body ddc-ok' }, say('doneWith', { size: formatBytes(state.freed) })),
              h('p', { key: 'done-note', className: 'ddc-note' }, say('keepArchive')),
            );
          } else if (ready && facts) {
            body.push(
              h('p', { key: 'q', className: 'ddc-body' }, say('question')),
              h(
                'dl',
                { key: 'facts', className: 'ddc-facts' },
                h('dt', null, say('session')),
                h('dd', null, shortId),
                h('dt', null, say('bytes')),
                h('dd', null, formatBytes(facts.bytes)),
                h('dt', null, say('cache')),
                h('dd', null, facts.projCache ? say('yes') : say('no')),
              ),
              h('p', { key: 'a', className: 'ddc-note' }, say('attachmentNote')),
              h('p', { key: 'b', className: 'ddc-note' }, say('keepArchive')),
            );
          }
          if (facts && facts.archived === false) {
            body.push(h('p', { key: 'arch', className: 'ddc-error' }, say('archivedRequired')));
          }
          if (state.error) {
            body.push(h('p', { key: 'err', className: 'ddc-error' }, say(state.error.key, state.error.params)));
          }

          const actions = [];
          if (done) {
            actions.push(
              h('button', { key: 'close', type: 'button', className: 'ddc-button', onClick: () => dialog.cancel() }, say('close')),
            );
          } else {
            actions.push(
              h(
                'button',
                {
                  key: 'cancel',
                  ref: cancelRef,
                  type: 'button',
                  className: 'ddc-button',
                  disabled: busy,
                  onClick: () => dialog.cancel(),
                },
                say('cancel'),
              ),
            );
            const blocked = !ready || (facts && facts.archived === false) || (facts && facts.exists === false);
            actions.push(
              h(
                'button',
                {
                  key: 'confirm',
                  ref: confirmRef,
                  type: 'button',
                  className: 'ddc-button ddc-button-danger',
                  disabled: busy || blocked,
                  onClick: () => {
                    void dialog.confirm();
                  },
                },
                busy ? say('working') : say('confirm'),
              ),
            );
          }

          return h(
            'div',
            {
              className: 'ddc-backdrop',
              role: 'presentation',
              onMouseDown: (event) => {
                if (event.target === event.currentTarget) dialog.cancel();
              },
            },
            h(
              'div',
              {
                className: 'ddc-panel',
                role: 'dialog',
                'aria-modal': 'true',
                'aria-label': say('title'),
              },
              h('h2', { className: 'ddc-title' }, say('title')),
              body,
              h('div', { className: 'ddc-actions' }, actions),
            ),
          );
        }

        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            { name: 'shell.overlay', id: 'dsh-del-chat', order: 55, locale: 'dsh-del-chat' },
            DialogHost,
          ),
        );
      },
    };
  },
});
