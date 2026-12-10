// Image style buttons (PRD §9). Nothing is added unless one is selected. The owner approves the wording at WI-6.
export const STYLES = [
  {
    id: 'native',
    label: 'Native',
    description: 'Secret iPhone shot, first person, natural light',
    sentence: 'Realistic, natural shadows. Natural realistic lighting. Raw, authentic iPhone shot. Unprofessional, unstaged, candid. First person POV, taken quickly and secretly, slightly tilted framing, slight phone grain.',
  },
  {
    id: 'professional',
    label: 'Professional',
    description: 'Studio product photo, clean and sharp',
    sentence: 'Professional studio product photo. Soft diffused studio lighting with a gentle fill light and soft natural studio shadows. Sharp focus, clean minimal high end catalog look.',
  },
  {
    id: 'unprofessional',
    label: 'Unprofessional',
    description: 'Casual iPhone snap, taken without a purpose',
    sentence: 'Realistic, natural shadows. Natural realistic lighting. Raw, authentic iPhone shot. Unprofessional. A quick careless phone snap taken without a purpose, slightly tilted, a little overexposed, slight phone grain.',
  },
];

export const STYLE_IDS = STYLES.map((s) => s.id);

export function applyStyle(prompt, styleId) {
  const style = STYLES.find((s) => s.id === styleId);
  return style ? `${prompt}\n\n${style.sentence}` : prompt;
}
