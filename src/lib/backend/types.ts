// The repository interface. Both data modes implement exactly this:
//   - SupabaseBackend: Postgres + Auth + Realtime + Storage + Edge Functions
//   - LocalBackend:    the same SQL migrations running in PGlite inside a Web Worker
// All business logic lives in SQL functions, so the UI only ever calls `rpc`.

export type DataMode = 'supabase' | 'local'

export interface SessionUser {
  id: string
  email: string | null
}

export interface MfaFactor {
  id: string
  status: 'verified' | 'unverified'
  friendly_name?: string
}

export interface SignUpInput {
  email: string
  password: string
  username: string
  country: string
  currency: string
  language: string
}

export type ChangeTopic = 'messages' | 'notifications' | 'orders' | 'any'

export interface Backend {
  mode: DataMode
  ready(): Promise<void>
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>

  getUser(): Promise<SessionUser | null>
  onAuthChange(cb: (user: SessionUser | null) => void): () => void
  signUp(input: SignUpInput): Promise<{ needsConfirmation: boolean }>
  signIn(email: string, password: string): Promise<void>
  sendMagicLink(email: string): Promise<{ simulatedLink?: string }>
  signOut(): Promise<void>
  updatePassword(password: string): Promise<void>

  mfa: {
    list(): Promise<MfaFactor[]>
    enroll(): Promise<{ factorId: string; secret: string; uri: string; qr?: string }>
    verify(factorId: string, code: string): Promise<void>
    unenroll(factorId: string): Promise<void>
    needsChallenge(): Promise<boolean>
    challenge(code: string): Promise<void>
  }

  /** Realtime row changes relevant to the signed-in user. */
  subscribe(topic: ChangeTopic, cb: () => void): () => void
  /** Ephemeral events (typing, presence) on a conversation channel. */
  channel(name: string, onEvent: (e: { type: string; userId: string; at: number }) => void): {
    send(type: string): void
    close(): void
  }

  uploadImage(bucket: 'listing-photos' | 'avatars', file: File): Promise<string>
}

export class BackendError extends Error {
  code?: string
  constructor(message: string, code?: string) {
    super(message)
    this.code = code
  }
}

/** Turn Postgres exception text into something users can read. */
export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : 'Something went wrong'
  return msg
    .replace(/^.*?ERROR:\s*/i, '')
    .replace(/\s*CONTEXT:.*$/s, '')
    .replace(/^error:\s*/i, '')
}
