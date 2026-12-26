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

  function rowFor(person) {
    const row = document.createElement('li');
    const name = document.createElement('bdi');
    name.textContent = person.name;
    row.append(name);
    return row;
  }

  function showRoom(state) {
    const host = state.self === state.host;
    byId('title').textContent = 'Room code';
    byId('room-id').textContent = state.code;
    byId('status').textContent = 'Connected to ' + state.origin;
    byId('leave').textContent = host ? 'End room for everyone' : 'Leave room';
    byId('count').textContent = state.members.length;
    const available = state.workspace !== undefined;
    const shared = Boolean(state.workspace);
    byId('share').hidden = !available || !host || shared;
    byId('stopShare').hidden = !host || !shared;
    byId('editShare').hidden = !host || shared || state.editable !== false;
    byId('browse').hidden = !shared || (host && !state.editable);
    byId('workspace-hint').textContent = !available
      ? 'This server supports calls only. Use a Phase 6 server for files.'
      : state.editable
        ? host ? 'Live editing · Open in Explorer to edit. Only you can save to disk.'
          : 'Live editing · Everyone in the room can edit. The host saves to disk.'
      : shared
        ? host ? 'Sharing a read-only snapshot with admitted guests.' : 'Read-only snapshot from the host.'
        : host ? 'Choose and review files before sharing.' : 'Waiting for the host to share files.';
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
    const changed = previousPhase !== phase;
    previousPhase = phase;
    setup.hidden = phase !== 'idle';
    byId('settings').hidden = setup.hidden;
    session.hidden = !setup.hidden;
    byId('lobby').hidden = phase !== 'active';
    byId('badge').textContent = {
      idle: 'Setup', connecting: 'Connecting', waiting: 'Pending', active: 'Connected',
    }[phase];

    if (phase === 'idle') {
      showError('form', state.notice);
      if (changed) byId('name').focus();
      return;
    }
    if (phase === 'active') {
      showRoom(state);
    } else {
      const waiting = phase === 'waiting';
      byId('title').textContent = waiting ? 'Waiting for approval' : 'Connecting…';
      byId('status').textContent = waiting ? 'Request sent for ' + state.code + '.' :
        state.origin + ' · ' + (state.problem ? state.problem + ' Retrying (' + state.attempts + ').' :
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
    'share', 'editShare', 'stopShare', 'browse']) {
    byId(type).addEventListener('click', () => vscode.postMessage({ type }));
  }
  vscode.postMessage({ type: 'ready' });
})();
