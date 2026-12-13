// Vite discovers curated images at build time; adding/removing a file updates the random selection.
const images = import.meta.glob('/public/media/avatars/*.{png,jpg,jpeg,webp,gif,avif}', {
  eager: true, query: '?url', import: 'default',
});

export const avatars = [
  { id: 'default', src: '/media/mrbrodinha_default.png', label: 'Default' },
  ...Object.keys(images).sort().map(path => {
    const id = path.slice(path.lastIndexOf('/') + 1);
    const name = id.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
    return { id, src: path.replace('/public', ''), label: name.charAt(0).toUpperCase() + name.slice(1) };
  }),
];

const rareAvatar = avatars.find(avatar => avatar.id === 'ough.png');
const regularAvatars = avatars.filter(avatar => avatar !== rareAvatar);

export function randomAvatar(random = Math.random) {
  const roll = random();
  if (rareAvatar && roll < 0.01) return rareAvatar;
  // Share the remaining 99% equally among the other images, including default.
  const regularRoll = rareAvatar ? (roll - 0.01) / 0.99 : roll;
  return regularAvatars[Math.floor(regularRoll * regularAvatars.length)];
}

export const avatarAnimations = ['spin', 'turn', 'bounce', 'float', 'wobble', 'pulse', 'flip', 'swing', 'squash', 'figure-eight'] as const;

export function randomAvatarAnimation() {
  return avatarAnimations[Math.floor(Math.random() * avatarAnimations.length)];
}
