export function receiptNumber(number) {
  const receipt = document.createElement('span');
  receipt.className = 'generation-receipt';
  receipt.textContent = '#' + number;
  receipt.addEventListener('click', (event) => event.stopPropagation());
  return receipt;
}
