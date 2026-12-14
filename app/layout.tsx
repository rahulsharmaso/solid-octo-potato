import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Chat to Pattern: hoodie prototype',
  description: 'Describe a hoodie, get a graded sewing pattern, DXF and a tech pack draft.',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
