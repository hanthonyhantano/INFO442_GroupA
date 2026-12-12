import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { loadAccount, saveAccount } from '../../account/accountApi'
import { readPhoto } from '../../profile/profile'
import '../../profile/profile.css'

function nameError(name) {
  if (!name.trim()) return 'Enter your name.'
  if (name.trim().length > 80) return 'Use 80 characters or fewer.'
  return ''
}

export default function AccountProfile() {
  const [saved, setSaved] = useState(null)
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [tried, setTried] = useState(false)
  const [attempt, retry] = useState(0)
  const lock = useRef(false)
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft)

  useEffect(() => {
    let current = true
    loadAccount()
      .then((account) => {
        if (current) {
          setSaved(account)
          setDraft(account)
          setError('')
        }
      })
      .catch((failure) => {
        if (current)
          setError(failure.code === 'NO_ACCOUNT' ? failure.message : 'Could not load your account.')
      })
    return () => {
      current = false
    }
  }, [attempt])

  useEffect(() => {
    if (!dirty) return
    const unload = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [dirty])

  if (!draft)
    return error ? (
      <p role="alert">
        {error}{' '}
        <button
          onClick={() => {
            setError('')
            retry(attempt + 1)
          }}
        >
          Retry
        </button>
      </p>
    ) : (
      <p role="status">Loading your account…</p>
    )

  const invalidName = nameError(draft.name)
  const showNameError = invalidName && tried
  const initial = (draft.name.trim()[0] || '?').toUpperCase()

  function set(key, value) {
    setDraft((d) => ({ ...d, [key]: value }))
    setError('')
    setStatus('')
  }

  async function save(e) {
    e.preventDefault()
    if (lock.current) return
    setTried(true)
    setStatus('')
    setError('')
    if (invalidName) {
      setError('Review the highlighted fields before saving.')
      return
    }
    lock.current = true
    setBusy(true)
    try {
      const next = await saveAccount(draft)
      setSaved(next)
      setDraft(next)
      setTried(false)
      setStatus('Account saved.')
      // Lets the sidebar show the new name and picture without a reload.
      window.dispatchEvent(new CustomEvent('account-profile-saved', { detail: next }))
    } catch (err) {
      setError(err.message || 'Save failed. Your changes are still here.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  async function upload(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file || lock.current) return
    lock.current = true
    setBusy(true)
    try {
      set('avatar', await readPhoto(file, 400))
    } catch (err) {
      setError(err.message || 'Could not read this photo.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const actions = (
    <div className="fp-actions">
      <button type="submit" form="account-profile" disabled={busy || !dirty} className="fp-save">
        {busy ? 'Working…' : 'Save'}
      </button>
    </div>
  )
  const host = document.getElementById('account-profile-actions')

  return (
    <form className="fp" id="account-profile" onSubmit={save} noValidate>
      {host ? createPortal(actions, host) : actions}
      <fieldset className="fp-account" disabled={busy}>
        <section className="fp-box">
          <h2>Your profile</h2>
          <div className="fp-logo-row">
            <label className="fp-upload fp-logo fp-avatar">
              {draft.avatar ? (
                <img src={draft.avatar} alt="Your profile picture" />
              ) : (
                <span className="fp-avatar-initial" aria-hidden="true">
                  {initial}
                </span>
              )}
              <input
                id="account-avatar-input"
                aria-label="Upload profile picture"
                type="file"
                accept="image/jpeg,image/png"
                onChange={upload}
              />
            </label>
            <div>
              <div className="fp-label">Profile picture</div>
              <small>Shown next to your name in the sidebar.</small>
              <div className="fp-logo-buttons">
                <button
                  type="button"
                  onClick={() => document.getElementById('account-avatar-input')?.click()}
                >
                  {draft.avatar ? 'Change picture' : 'Upload picture'}
                </button>
                {draft.avatar && (
                  <button type="button" onClick={() => set('avatar', '')}>
                    Remove picture
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="fp-pair">
            <label>
              Name
              <input
                value={draft.name}
                autoComplete="name"
                maxLength={80}
                onChange={(e) => set('name', e.target.value)}
                aria-invalid={!!showNameError}
                aria-describedby={showNameError ? 'account-name-error' : undefined}
              />
              {showNameError && (
                <small className="fp-error" id="account-name-error">
                  {invalidName}
                </small>
              )}
            </label>
            <label>
              Email
              <input value={draft.email} readOnly disabled />
              <small>Your sign-in email can’t be changed here.</small>
            </label>
          </div>
        </section>
      </fieldset>
      {error && (
        <p role="alert" className="fp-error">
          {error}
        </p>
      )}
      <div className="fp-footer">
        <span role="status">{status || (dirty ? 'Unsaved changes' : '')}</span>
        {dirty && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDraft(saved)
              setError('')
              setTried(false)
              setStatus('Changes discarded.')
            }}
          >
            Discard changes
          </button>
        )}
      </div>
    </form>
  )
}