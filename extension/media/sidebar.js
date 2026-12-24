(() => {
  const vscode = acquireVsCodeApi();
  const byId = id => document.getElementById(id);
  const setup = byId('setup');
  const review = byId('review');
  const devices = ['microphone', 'camera'];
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
    byId('action').textContent = joining ? 'Preview guest setup' : 'Preview host setup';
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
  for (const device of devices) {
    byId(device).addEventListener('click', () => {
      byId(device).setAttribute('aria-checked', String(!enabled(device)));
    });
  }

  setup.addEventListener('submit', event => {
    event.preventDefault();
    vscode.postMessage({
      type: 'review', mode, name: byId('name').value,
      code: mode === 'join' ? byId('code').value : '',
      microphone: enabled('microphone'), camera: enabled('camera'),
    });
  });

  window.addEventListener('message', ({ data }) => {
    if (data?.type !== 'result') return;
    const { preview, errors = {} } = data;
    for (const field of ['name', 'code', 'form']) showError(field, errors[field]);
    if (!preview) {
      if (errors.name || errors.code) byId(errors.name ? 'name' : 'code').focus();
      return;
    }

    const guest = preview.mode === 'join';
    byId('title').textContent = guest ? 'Guest preview' : 'Host preview';
    byId('person').textContent = preview.name;
    byId('room').hidden = !guest;
    byId('room-id').textContent = preview.code || '';
    byId('audio').textContent = preview.microphone ? 'On at join' : 'Muted';
    byId('video').textContent = preview.camera ? 'On at join' : 'Off';
    byId('status').textContent = guest
      ? 'The code format is valid. No join request was sent. Your devices are off.'
      : 'No room was created. Your devices and workspace remain private.';
    setup.hidden = true;
    review.hidden = false;
    byId('title').focus();
  });

  byId('back').addEventListener('click', () => {
    review.hidden = true;
    setup.hidden = false;
    byId('name').focus();
  });
})();
