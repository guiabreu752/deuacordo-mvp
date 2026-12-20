// URL e chave pública (anon) do Supabase. A chave anon é pública por desenho
// (vai para o navegador); a proteção dos dados é feita no servidor.
export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://oiveubsshejiqsbfkalc.supabase.co'
export const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_NDdrht8taW_fZPXlOD-pkA_ZSDyCWr4'
