import { createBrowserClient } from '@supabase/ssr'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase-config'

// Cliente do navegador. A sessão fica em cookies (e não só no localStorage),
// para que as Server Actions consigam identificar o usuário com segurança.
export const supabase = createBrowserClient(SUPABASE_URL, SUPABASE_ANON_KEY)
