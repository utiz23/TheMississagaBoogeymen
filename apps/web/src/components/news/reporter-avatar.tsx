import Image from 'next/image'
import { REPORTERS, type ReporterId } from '@eanhl/db/news'
import { initialsColor } from '@/lib/news/avatar-color'
import { portraitSrc } from '@/lib/news/portraits'

const SIZES = {
  sm: { box: 'h-7 w-7 text-[10px]', px: 28 },
  md: { box: 'h-9 w-9 text-xs', px: 36 },
  lg: { box: 'h-16 w-16 text-2xl', px: 64 },
} as const

/**
 * A reporter's square badge: the portrait, or the initials on the tint when
 * the reporter has no portrait (June Halberd, retired).
 *
 * The image optimizer makes the small sizes from the 256 px file, so a page
 * never loads more than the badge needs. The tint shows until the picture loads.
 */
export function ReporterAvatar({
  reporter,
  size = 'md',
}: {
  reporter: ReporterId
  size?: 'sm' | 'md' | 'lg'
}) {
  const r = REPORTERS[reporter]
  const { box, px } = SIZES[size]
  const src = portraitSrc(reporter)
  if (src !== null) {
    return (
      <span
        className={`${box} inline-flex shrink-0 overflow-hidden`}
        style={{ backgroundColor: r.tint }}
      >
        <Image
          src={src}
          alt={r.name}
          width={px}
          height={px}
          className="h-full w-full object-cover"
        />
      </span>
    )
  }
  return (
    <span
      className={`${box} inline-flex shrink-0 items-center justify-center font-condensed font-bold`}
      style={{ backgroundColor: r.tint, color: initialsColor(r.tint) }}
      aria-hidden
    >
      {r.initials}
    </span>
  )
}
