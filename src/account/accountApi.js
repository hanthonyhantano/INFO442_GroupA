import { supabase } from '../lib/supabase'

async function currentUser() {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  const user = data.session?.user
  if (!user || user.is_anonymous) {
    throw Object.assign(new Error('Sign in with your producer account to edit your profile.'), {
      code: 'NO_ACCOUNT',
    })
  }
  return user
}

// Falls back to the name from sign-up until the producer saves their own.
function toAccount(row, user) {
  return {
    name: row?.display_name || user.user_metadata?.full_name || user.user_metadata?.name || '',
    avatar: row?.avatar ?? '',
    email: user.email ?? '',
  }
}

export async function loadAccount() {
  const user = await currentUser()
  const { data, error } = await supabase
    .from('account_profiles')
    .select('display_name, avatar')
    .eq('user_id', user.id)
    .maybeSingle()
  if (error) throw error
  return toAccount(data, user)
}

export async function saveAccount({ name, avatar }) {
  const user = await currentUser()
  const { data, error } = await supabase
    .from('account_profiles')
    .upsert({
      user_id: user.id,
      display_name: name.trim(),
      avatar: avatar || null,
      updated_at: new Date().toISOString(),
    })
    .select('display_name, avatar')
    .single()
  if (error) {
    console.error('saveAccount failed:', error)
    throw new Error(error.message || 'Save failed. Your changes are still here.')
  }
  return toAccount(data, user)
}