import { Link } from '@tanstack/react-router'

export function NotFound() {
  return (
    <div className="py-24 text-center">
      <p className="text-5xl mb-4" aria-hidden>◇</p>
      <h1 className="text-2xl font-semibold">This page could not be found</h1>
      <p className="mt-2 text-ink-3">Maybe the card went back into the binder.</p>
      <Link to="/" className="inline-block mt-6 text-accent hover:underline">Back to the start</Link>
    </div>
  )
}
