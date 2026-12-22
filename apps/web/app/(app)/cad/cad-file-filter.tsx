'use client'

import { useRouter } from 'next/navigation'
import { Select } from '@/components/ui/select'

export function CadFileFilter({
  value,
  options,
}: {
  value: string
  options: { extension: string; label: string }[]
}) {
  const router = useRouter()
  return (
    <label className="flex items-center gap-2 text-sm">
      File type
      <Select
        key={value}
        defaultValue={value}
        onChange={(event) => {
          const extension = event.currentTarget.value
          router.push(extension ? `/cad?type=${encodeURIComponent(extension)}` : '/cad')
        }}
      >
        <option value="">All file types</option>
        {options.map(({ extension, label }) => (
          <option key={extension} value={extension}>
            {label} (.{extension})
          </option>
        ))}
      </Select>
    </label>
  )
}
