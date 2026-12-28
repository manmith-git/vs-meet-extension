(() => {
  const vscode = acquireVsCodeApi();
  const byId = id => document.getElementById(id);
  const setup = byId('setup');
  const session = byId('session');
  let preferredServer;
  let mode = 'create';

  function showError(field, message = '') {
    byId(field + '-error').textContent = message;
    if (field !== 'form') byId(field).setAttribute('aria-invalid', String(Boolean(message)));
  }

  function selectMode(next) {
    mode = next;
    const joining = mode === 'join';
    for (const item of ['create', 'join']) {
      byId(item).setAttribute('aria-pressed', String(item === mode));
    }
    byId('code-field').hidden = !joining;
    byId('code').disabled = !joining;
    byId('action').textContent = joining ? 'Request to join' : 'Create room';
    showError('code');
    showError('form');
  }

  for (const item of ['create', 'join']) {
    byId(item).addEventListener('click', () => selectMode(item));
  }
  for (const field of ['name', 'code']) {
    byId(field).addEventListener('input', () => showError(field));
  }
  const enabled = id => byId(id).getAttribute('aria-checked') === 'true';
  byId('microphone').addEventListener('click', () => {
    byId('microphone').setAttribute('aria-checked', String(!enabled('microphone')));
  });
  byId('server').addEventListener('change', () => showError('form'));

  setup.addEventListener('submit', event => {
    event.preventDefault();
    vscode.postMessage({
      type: 'enter', mode, name: byId('name').value, server: byId('server').value,
      code: mode === 'join' ? byId('code').value : '',
      microphone: enabled('microphone'), camera: false,
    });
  });

  let previousPhase = 'idle';
  let copyTimer;
  const chat = byId('chat');
  const message = byId('message');
  const log = byId('messages');
  const unread = byId('unread');
  const seen = new Set();
  let self;
  let pending;
  let newCount = 0;

  function composer() {
    byId('send').disabled = Boolean(pending) || !message.value.trim();
    byId('remaining').textContent = pending ? 'Sending…' :
      message.value.length ? message.value.length + ' / ' + message.maxLength : 'Enter to send';
  }

  function resetChat(next) {
    self = next;
    pending = undefined;
    newCount = 0;
    seen.clear();
    log.replaceChildren();
    log.hidden = unread.hidden = true;
    chat.open = false;
    byId('empty-chat').hidden = false;
    byId('chat-error').textContent = message.value = '';
    composer();
  }

  function receive(messages) {
    const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
    for (const item of messages) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      const entry = document.createElement('article');
      entry.className = 'peer-' + item.color;
      const author = document.createElement('bdi');
      author.textContent = item.sender === self ? 'You' : item.name;
      const time = document.createElement('time');
      time.textContent = new Date(item.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const text = document.createElement('p');
      text.textContent = item.text;
      entry.append(author, time, text);
      log.append(entry);
      if (seen.size > Number(log.dataset.limit)) {
        seen.delete(seen.values().next().value);
        log.firstElementChild.remove();
      }
      if (!chat.open && item.sender !== self) {
        unread.hidden = false;
        unread.textContent = ++newCount + ' new';
      }
    }
    log.hidden = !seen.size;
    byId('empty-chat').hidden = Boolean(seen.size);
    if (atEnd) log.scrollTop = log.scrollHeight;
  }

  chat.addEventListener('toggle', () => {
    if (!chat.open) return;
    unread.hidden = true;
    newCount = 0;
    log.scrollTop = log.scrollHeight;
  });
  message.addEventListener('input', composer);
  message.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      byId('compose').requestSubmit();
    }
  });
  byId('compose').addEventListener('submit', event => {
    event.preventDefault();
    if (!self || pending || !message.value.trim()) return;
    pending = message.value;
    byId('chat-error').textContent = '';
    composer();
    vscode.postMessage({ type: 'chat', self, text: pending });
  });

  function rowFor(person) {
    const row = document.createElement('li');
    const name = document.createElement('bdi');
    name.textContent = person.name;
    row.append(name);
    return row;
  }

  function showRoom(state) {
    chat.hidden = !state.social;
    if (state.self !== self) resetChat(state.self);
    const host = state.self === state.host;
    byId('title').textContent = 'Room code';
    byId('room-id').textContent = state.code;
    byId('status').textContent = 'Connected to ' + state.serverName;
    byId('leave').textContent = host ? 'End room for everyone' : 'Leave room';
    byId('count').textContent = state.members.length;
    const available = state.workspace !== undefined;
    const shared = Boolean(state.workspace);
    byId('share').hidden = !available || !host || shared;
    byId('stopShare').hidden = !host || !shared;
    byId('editShare').hidden = !host || shared || state.editable !== false;
    const canBrowse = shared && (!host || state.editable);
    byId('browse').hidden = !canBrowse || state.workspaceMode !== 'ready';
    byId('pickFile').hidden = !canBrowse;
    const streaming = Boolean(state.terminal);
    byId('terminal').hidden = state.terminal === undefined || (!host && !streaming);
    byId('shareOutput').hidden = !host || streaming || state.members.length < 2;
    byId('stopOutput').hidden = !host || !streaming;
    byId('watchOutput').hidden = host || !streaming;
    byId('terminalHint').textContent = streaming
      ? host ? 'Sharing new command output with admitted guests.' : 'Watch future output. Only the host can type.'
      : state.members.length < 2 ? 'Admit a guest to share output.' : 'Share new output from one terminal. Guests cannot type.';
    byId('workspace-hint').textContent = !available
      ? 'This server supports calls only. Update the server to share files.'
      : state.editable
        ? host ? 'Live editing · Open a shared file to edit. Only you can save to disk.'
          : 'Live editing · Everyone in the room can edit. The host saves to disk.'
      : shared
        ? host ? 'Sharing a read-only snapshot with admitted guests.' : 'Read-only snapshot from the host.'
        : host ? 'Choose and review files before sharing.' : 'Waiting for the host to share files.';
    if (canBrowse && state.workspaceMode !== 'ready') {
      byId('workspace-hint').textContent += ' To add a folder, prepare this window before the next room.';
    }
    const voice = state.members.find(p => p.id === state.self)?.voice;
    byId('voice').hidden = Boolean(voice);
    byId('hangup').hidden = !voice;
    byId('mute').hidden = !voice || voice.muted;
    byId('stopCamera').hidden = !voice?.camera;
    byId('external').textContent = voice ? 'Move call to browser' : 'Open call in browser';
    byId('voice-hint').textContent = voice
      ? 'Start your camera or microphone in the call tab. Leaving the call keeps your seat.'
      : 'Join muted. A direct call can reveal your IP address to peers.';
    byId('members').replaceChildren(...state.members.map(person => {
      const row = rowFor(person);
      if (state.social) row.className = 'peer-' + person.color;
      if (person.id === state.self) row.firstChild.append(' (you)');
      if (person.voice) {
        const status = document.createElement('span');
        status.className = 'voice-status';
        status.textContent = (person.voice.muted ? 'Muted' : 'Mic on') +
          (person.voice.camera ? ' · Video on' : '');
        row.append(status);
      }
      if (person.id === state.host) {
        const tag = document.createElement('span');
        tag.className = 'badge';
        tag.textContent = 'Host';
        row.append(tag);
      } else if (host && state.canRemove) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'remove';
        button.textContent = 'Remove';
        button.setAttribute('aria-label', 'Remove ' + person.name);
        button.addEventListener('click', () =>
          vscode.postMessage({ type: 'moderate', id: person.id, decision: 'remove' }));
        row.append(button);
      }
      return row;
    }));

    const focused = document.activeElement?.dataset.request;
    byId('pending').hidden = !host || !state.requests.length;
    const requests = byId('requests');
    requests.replaceChildren();
    if (!host) return;
    for (const person of state.requests) {
      const row = rowFor(person);
      const actions = document.createElement('div');
      actions.className = 'actions';
      row.append(actions);
      requests.append(row);
      for (const decision of ['approve', 'deny']) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = decision === 'approve' ? 'Admit' : 'Deny';
        button.dataset.request = person.id + decision;
        button.setAttribute('aria-label', button.textContent + ' ' + person.name);
        button.addEventListener('click', () =>
          vscode.postMessage({ type: 'moderate', id: person.id, decision }));
        actions.append(button);
        if (focused === button.dataset.request) button.focus();
      }
    }
    if (focused && !requests.contains(document.activeElement)) {
      (requests.querySelector('button') || byId('copy')).focus();
    }
  }

  function render(state) {
    const { phase } = state;
    if (phase !== 'active' && self) {
      resetChat();
      byId('members').replaceChildren();
      byId('requests').replaceChildren();
      byId('room-id').textContent = '';
      clearTimeout(copyTimer);
      byId('copy').textContent = 'Copy';
    }
    const changed = previousPhase !== phase;
    previousPhase = phase;
    setup.hidden = phase !== 'idle';
    byId('workspaceSetup').hidden = setup.hidden || state.workspaceMode === 'ready' || Boolean(state.draftCount);
    const empty = state.workspaceMode === 'empty';
    byId('prepareWorkspace').textContent = empty ? 'Add a local folder…' : 'Save workspace as…';
    byId('prepareHint').textContent = empty
      ? 'Start with a local folder, or join now and open individual files.'
      : 'Save this window as a workspace before connecting to see shared folders alongside your project. You can also join and open individual files.';
    byId('settings').hidden = setup.hidden;
    session.hidden = !setup.hidden;
    byId('lobby').hidden = phase !== 'active';
    byId('badge').textContent = {
      idle: 'Setup', connecting: 'Connecting', waiting: 'Pending', active: 'Connected',
    }[phase];

    const recovery = phase === 'idle' && Boolean(state.retry || state.draftCount);
    byId('recovery').hidden = !recovery;
    byId('interruption').textContent = recovery ? state.notice : '';
    byId('reviewDrafts').hidden = byId('draft-hint').hidden = !state.draftCount;
    byId('draft-hint').textContent = state.draftCount
      ? 'Unsaved files (' + state.draftCount + ') are in memory. Review before closing this window.' : '';
    byId('retry').hidden = byId('retry-hint').hidden = !state.retry;
    byId('retry-hint').textContent = state.retry
      ? 'As ' + state.retry.name + ' on ' + state.retry.serverName + '. Calls stay off.' : '';
    byId('retry').textContent = state.retry?.mode === 'join' ? 'Request to rejoin' : 'Create a new room';
    if (phase === 'idle') {
      showError('form', recovery ? '' : state.notice);
      if (changed) byId(state.draftCount ? 'reviewDrafts' : state.retry ? 'retry' : 'name').focus();
      return;
    }
    if (phase === 'active') {
      showRoom(state);
    } else {
      const waiting = phase === 'waiting';
      byId('title').textContent = waiting ? 'Waiting for approval' : 'Connecting…';
      byId('status').textContent = waiting ? 'Request sent for ' + state.code + '.' :
        state.serverName + ' · ' + (state.problem ? state.problem + ' Retrying (' + state.attempts + ').' :
          state.remote ? 'A sleeping server may take about a minute to start.' : 'Checking the local server.');
      byId('leave').textContent = 'Cancel';
    }
    if (changed) byId('title').focus();
  }

  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'server' && data.preferred !== preferredServer) {
      preferredServer = data.preferred;
      byId('server').querySelector('[value=custom]').hidden = preferredServer !== 'custom';
      byId('server').value = preferredServer;
    }
    if (data?.type === 'state') render(data.state);
    if (data?.type === 'chat' && self && self === data.self) receive(data.messages);
    if (data?.type === 'chatResult' && self && self === data.self && pending) {
      if (data.result === 'sent') {
        if (pending === message.value) message.value = '';
        log.scrollTop = log.scrollHeight;
      } else {
        byId('chat-error').textContent = data.result === 'slow' ? 'Too many messages. Wait a few seconds.' :
          data.result === 'invalid' ? 'Check the message length and remove control characters.' :
            'Delivery unconfirmed. Check the room before retrying.';
      }
      pending = undefined;
      composer();
    }
    if (data?.type === 'errors') {
      const { errors } = data;
      for (const field of ['name', 'code', 'form']) showError(field, errors[field]);
      if (errors.name || errors.code) byId(errors.name ? 'name' : 'code').focus();
    }
    if (data?.type === 'copied') {
      clearTimeout(copyTimer);
      byId('copy').textContent = 'Copied';
      copyTimer = setTimeout(() => { byId('copy').textContent = 'Copy'; }, 1600);
    }
  });
  for (const type of ['copy', 'settings', 'leave', 'voice', 'external', 'mute', 'stopCamera', 'hangup',
    'share', 'editShare', 'stopShare', 'browse', 'pickFile', 'prepareWorkspace',
    'shareOutput', 'stopOutput', 'watchOutput', 'retry', 'reviewDrafts']) {
    byId(type).addEventListener('click', () => vscode.postMessage({ type }));
  }
  vscode.postMessage({ type: 'ready' });
})();
