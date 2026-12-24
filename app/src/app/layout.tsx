export const dynamic = 'force-dynamic' // each page gets its own nonce
export const metadata = { title: 'Stack trial (prototype)' }; export const viewport = { width: 'device-width', initialScale: 1 }
export default function L({ children }: { children: React.ReactNode }) { return <html lang="en"><body style={{ font: '16px/1.5 system-ui', maxWidth: 680, margin: '0 auto', padding: 16 }}>{children}</body></html> }
