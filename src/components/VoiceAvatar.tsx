import { useState } from 'react';

interface VoiceAvatarProps {
  name: string;
  avatarUrl?: string;
  isCloned?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export function VoiceAvatar({
  name,
  avatarUrl,
  isCloned = false,
  size = 'md',
}: VoiceAvatarProps) {
  const [failed, setFailed] = useState(false);

  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'lg'
        ? 'w-14 h-14 text-base'
        : 'w-11 h-11 text-sm';

  const cleanedName = name.replace(/\([^)]*\)/g, ' ').trim();
  const words = cleanedName
    .split(/[\s·\-_/]+/)
    .map((w) => w.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ0-9]/g, ''))
    .filter(Boolean);

  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (words[0]?.slice(0, 2) ?? 'VS').toUpperCase();

  if (avatarUrl && !failed) {
    return (
      <img
        src={avatarUrl}
        alt={`Retrato de ${name}`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} rounded-lg shrink-0 flex items-center justify-center font-semibold tracking-tight border ${
        isCloned
          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
      }`}
    >
      {initials || 'VS'}
    </div>
  );
}
