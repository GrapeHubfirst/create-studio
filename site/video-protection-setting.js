import { showKeySetup } from './logs/key-setup.js';
import { enablePlayback } from './logs/device.js';

export function videoProtectionSetting(section, dialog, api) {
  const toggle = section.querySelector('[role=switch]');
  const label = section.querySelector('#video-protection-value');
  const status = section.querySelector('[role=status]');
  const key = section.querySelector('a');
  const steps = [...dialog.querySelectorAll('.privacy-step')];
  const progress = [...dialog.querySelectorAll('#privacy-progress li')];
  const newKey = dialog.querySelector('#privacy-new-key');
  const existingKey = dialog.querySelector('#privacy-existing-key');
  const recoveryTitle = dialog.querySelector('#privacy-recovery-title');
  const recoveryHeading = recoveryTitle.textContent;
  const close = dialog.querySelector('#privacy-close');
  const back = dialog.querySelector('#privacy-back');
  const enable = dialog.querySelector('#privacy-enable');
  const message = dialog.querySelector('#privacy-walkthrough-status');
  let revision = 0;
  let visible = false;
  let state;

  async function load() {
    const request = ++revision;
    visible = true;
    toggle.disabled = true;
    toggle.setAttribute('aria-busy', 'true');
    key.hidden = true;
    status.textContent = '';
    label.textContent = 'Loading…';
    try {
      const result = await api('GET', '/api/privacy/protection');
      if (revision !== request) return;
      state = result;
      section.hidden = false;
      toggle.setAttribute('aria-checked', String(state.enabled));
      label.textContent = state.enabled ? 'On' : 'Off';
      key.hidden = !state.has_owner_key;
      toggle.disabled = !state.can_manage || (!state.available && !state.enabled);
      if (!state.can_manage) status.textContent = 'Your workspace owner manages video protection.';
      else if (toggle.disabled) status.textContent = 'Video key setup is closed for this workspace.';
    } catch (e) {
      if (revision !== request) return;
      label.textContent = '';
      section.hidden = e.status === 404;
      status.textContent = e.message;
    } finally {
      if (revision === request) toggle.removeAttribute('aria-busy');
    }
  }

  function showStep(current) {
    steps.forEach((step, i) => {
      step.hidden = i !== current;
      progress[i].classList.toggle('now', i === current);
      progress[i].classList.toggle('done', i < current);
      if (i === current) progress[i].setAttribute('aria-current', 'step');
      else progress[i].removeAttribute('aria-current');
    });
    const heading = steps[current].querySelector('h2');
    dialog.setAttribute('aria-labelledby', heading.id);
    message.textContent = '';
    dialog.scrollTop = 0;
    heading.focus({ preventScroll: true });
  }

  function firstStep() {
    newKey.replaceChildren();
    showStep(0);
  }

  function saving(busy) {
    close.disabled = busy;
    back.disabled = busy;
    enable.disabled = busy;
  }

  async function finish() {
    if (dialog.open) showStep(2);
    if (visible) await load();
  }

  close.onclick = () => dialog.close();
  back.onclick = firstStep;
  dialog.querySelector('#privacy-done').onclick = () => dialog.close();
  dialog.addEventListener('cancel', (event) => {
    if (close.disabled) event.preventDefault();
  });
  dialog.addEventListener('close', async () => {
    newKey.replaceChildren();
    if (!visible) return;
    await load();
    if (!dialog.open && visible) toggle.focus({ preventScroll: true });
  });
  dialog.querySelector('#privacy-next').onclick = async () => {
    const { person_id, has_owner_key } = state;
    recoveryTitle.textContent = has_owner_key ? enable.textContent : recoveryHeading;
    newKey.hidden = has_owner_key;
    existingKey.hidden = !has_owner_key;
    showStep(1);
    if (has_owner_key) return;
    const container = document.createElement('div');
    newKey.replaceChildren(container);
    message.textContent = 'Loading…';
    try {
      await showKeySetup(container, person_id, async () => {
        await finish();
        try { await enablePlayback(); }
        catch (e) { if (visible) status.textContent = e.message; }
      }, firstStep, { cancelLabel: back.textContent, onSaving: saving });
      if (container.isConnected) message.textContent = '';
    } catch (e) {
      if (container.isConnected) message.textContent = e.message;
    }
  };
  enable.onclick = async () => {
    message.textContent = '';
    saving(true);
    try {
      await api('PUT', '/api/privacy/protection', { enabled: true });
      await finish();
    } catch (e) {
      message.textContent = e.message;
    } finally {
      saving(false);
    }
  };

  toggle.onclick = async () => {
    if (toggle.disabled) return;
    if (!state.enabled) {
      const look = 'platinum'; // one look (D-339)
      for (const image of dialog.querySelectorAll('[data-example]'))
        image.src = '/media/video-encryption/' + image.dataset.example + '-' + look + '.png';
      dialog.showModal();
      firstStep();
      return;
    }
    const request = revision;
    toggle.disabled = true;
    toggle.setAttribute('aria-busy', 'true');
    status.textContent = '';
    try {
      await api('PUT', '/api/privacy/protection', { enabled: false });
      if (visible) await load();
    } catch (e) {
      if (request !== revision) return;
      await load();
      if (visible) status.textContent = e.message;
    }
  };

  return { load, close() {
    visible = false;
    revision++;
    if (dialog.open) dialog.close();
    newKey.replaceChildren();
  } };
}
