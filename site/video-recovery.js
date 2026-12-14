import { deviceKey, enablePlayback, privateApi, recover, unlockSavedVideo } from './logs/device.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
};

export function recoveryForm(identity, onRestored, onCancel) {
  const form = el('form', 'video-recovery-form');
  const label = el('label', 'key-label', 'Recovery code');
  const field = el('input', 'field');
  field.type = 'password';
  field.autocomplete = 'off';
  field.spellcheck = false;
  field.setAttribute('autocapitalize', 'none');
  field.required = true;
  label.append(field);
  const message = el('p', 'msg');
  message.setAttribute('role', 'alert');
  const submit = el('button', 'pill-btn primary', 'Restore my key');
  submit.type = 'submit';
  const actions = el('div', 'modal-actions');
  if (onCancel) {
    const cancel = el('button', 'pill-btn ghost', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', onCancel);
    actions.append(cancel);
  }
  actions.append(submit);
  form.append(el('p', '', 'Paste your recovery code to trust this browser.'), label, message, actions);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = field.value.trim();
    if (!code || submit.disabled) return;
    submit.disabled = field.readOnly = true;
    message.textContent = '';
    try {
      await recover(identity, code);
    } catch {
      message.textContent = 'Check your recovery code and try again.';
      submit.disabled = field.readOnly = false;
      field.select();
      return;
    }
    field.value = '';
    try {
      await enablePlayback().catch(() => {});
      await onRestored();
    } catch (error) {
      message.textContent = error.message;
    } finally {
      submit.disabled = field.readOnly = false;
    }
  });
  return form;
}

let restoring;
export function restoreVideoKey() {
  if (restoring) return restoring;
  restoring = (async () => {
    const identity = await privateApi('identity');
    if (!identity.public_jwk || await deviceKey(identity)) return false;
    return new Promise((resolve) => {
      const dialog = el('dialog', 'modal settings privacy-walkthrough');
      const head = el('div', 'modal-head');
      const title = el('strong', '', 'Restore your video key');
      title.id = 'video-recovery-title';
      head.append(title);
      dialog.setAttribute('aria-labelledby', title.id);
      const form = recoveryForm(identity, () => {
        dialog.close('restored');
        window.dispatchEvent(new Event('rendr-video-key-restored'));
      }, () => dialog.close());
      dialog.append(head, form);
      dialog.addEventListener('close', () => {
        const restored = dialog.returnValue === 'restored';
        dialog.remove();
        resolve(restored);
      }, { once: true });
      document.body.append(dialog);
      dialog.showModal();
      form.querySelector('input').focus();
    });
  })().finally(() => { restoring = null; });
  return restoring;
}

export async function unlockVideoJob(url) {
  if (await unlockSavedVideo(url)) return true;
  return await restoreVideoKey() && unlockSavedVideo(url);
}
