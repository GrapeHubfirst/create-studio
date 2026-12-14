import { enroll, newIdentity } from './device.js';

// The key leaves this device only as an encrypted backup, after the customer confirms.
export async function showKeySetup(container, person, onSaved, onCancel, { cancelLabel = 'Cancel', onSaving } = {}) {
  const created = await newIdentity(person);
  if (!container.isConnected) return;
  const message = document.createElement('p');
  message.textContent = 'Save this recovery code in your password manager. Confirming starts protection for your saved videos. Rendr cannot replace a lost code.';
  const code = document.createElement('code');
  code.className = 'recovery-code';
  code.translate = false;
  code.textContent = created.recoveryCode;
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'pill-btn primary';
  save.textContent = 'I saved my recovery code';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'pill-btn ghost';
  cancel.textContent = cancelLabel;
  cancel.onclick = () => {
    container.replaceChildren();
    onCancel();
  };
  const error = document.createElement('p');
  error.className = 'msg';
  error.setAttribute('role', 'alert');
  save.onclick = async () => {
    save.disabled = true;
    cancel.disabled = true;
    error.textContent = '';
    onSaving?.(true);
    try {
      await enroll(person, created);
      container.replaceChildren();
      await onSaved();
    } catch (e) {
      error.textContent = e.message;
      save.disabled = false;
      cancel.disabled = false;
    } finally {
      onSaving?.(false);
    }
  };
  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  actions.append(cancel, save);
  container.replaceChildren(message, code, actions, error);
  save.focus();
}
