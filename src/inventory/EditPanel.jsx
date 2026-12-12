import { useRef, useState } from 'react'
import { storageUrl } from '../lib/farmPhotos'
import { readPhoto } from '../profile/profile'
import placeholderPhoto from '../profile/assets/gallery.png'
import { COOKING_METHODS } from './inventory'

export default function EditPanel({
  cut, isNew, draft, errors, saving, saveError, confirmDiscard, partOptions, batchOptions,
  onChange, onStep, onSave, onClose, onDiscard, onKeep,
}) {
  const held = cut?.held ?? 0
  // "-" stops at 0 and at the held count, so it can't push on hand below held.
  const canDecrease = Number(draft.onHand) > held
  const fileInput = useRef(null)
  const [photoError, setPhotoError] = useState('')
  const photoUrl = draft.photo ? storageUrl(draft.photo, 'produtcut-photos') : ''

  // Keeps tags in the standard order, so the product page always opens on the first one.
  function toggleTag(method) {
    const current = draft.cookingTags ?? []
    const next = current.includes(method) ? current.filter((t) => t !== method) : [...current, method]
    onChange('cookingTags', COOKING_METHODS.filter((m) => next.includes(m)))
  }

  async function choosePhoto(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    setPhotoError('')
    try {
      onChange('photo', await readPhoto(file, 800))
    } catch (error) {
      setPhotoError(error.message || 'Could not read this photo.')
    }
  }

  return (
    <aside className="inv-panel" aria-label={isNew ? 'Add cut' : 'Edit cut'}>
      <div className="inv-panel-top">
        <span className="inv-panel-label">{isNew ? 'NEW CUT' : 'SELECTED'}</span>
        <button type="button" className="inv-panel-close" aria-label="Close panel" onClick={onClose}>×</button>
      </div>

      <button
        type="button"
        className="inv-panel-photo"
        aria-label={draft.photo ? 'Change photo' : 'Add photo'}
        onClick={() => fileInput.current?.click()}
      >
        <img src={photoUrl || placeholderPhoto} alt="" />
      </button>
      <div className="inv-photo-actions">
        <button type="button" onClick={() => fileInput.current?.click()}>
          {draft.photo ? 'Change photo' : 'Add photo'}
        </button>
        {draft.photo && (
          <button type="button" onClick={() => onChange('photo', '')}>Remove photo</button>
        )}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png"
        hidden
        aria-label="Upload cut photo"
        onChange={choosePhoto}
      />
      {photoError && <span className="inv-error" role="alert">{photoError}</span>}

      {isNew ? (
        <>
          <label htmlFor="inv-new-name">Name</label>
          <input
            id="inv-new-name"
            className="inv-text"
            value={draft.name}
            onChange={(event) => onChange('name', event.target.value)}
          />
          {errors.name && <span className="inv-error" role="alert">{errors.name}</span>}

          <label htmlFor="inv-part">Part of the cow</label>
          <select id="inv-part" value={draft.partId} onChange={(event) => onChange('partId', event.target.value)}>
            <option value="">Choose a part</option>
            {partOptions.map((part) => <option key={part.id} value={part.id}>{part.name}</option>)}
          </select>
          {errors.partId && <span className="inv-error" role="alert">{errors.partId}</span>}

          <label htmlFor="inv-batch">Batch</label>
          <select id="inv-batch" value={draft.batchId} onChange={(event) => onChange('batchId', event.target.value)}>
            <option value="">Choose a batch</option>
            {batchOptions.map((batch) => <option key={batch.id} value={batch.id}>{batch.label}</option>)}
          </select>
          {errors.batchId && <span className="inv-error" role="alert">{errors.batchId}</span>}
        </>
      ) : (
        <h2>{cut.name}</h2>
      )}

      <span className="inv-label" id="inv-cook-label">Cooking methods</span>
      <div className="inv-cook-tags" role="group" aria-labelledby="inv-cook-label">
        {COOKING_METHODS.map((method) => {
          const on = (draft.cookingTags ?? []).includes(method)
          return (
            <button
              key={method}
              type="button"
              className={on ? 'inv-cook-tag is-on' : 'inv-cook-tag'}
              aria-pressed={on}
              onClick={() => toggleTag(method)}
            >
              {method}
            </button>
          )
        })}
      </div>
      <small className="inv-hint">Shown as tags and recipes on the product page.</small>

      <label htmlFor="inv-description">Description</label>
      <textarea
        id="inv-description"
        rows={3}
        value={draft.description}
        onChange={(event) => onChange('description', event.target.value)}
      />

      <div className="inv-panel-pair">
        <div>
          <label htmlFor="inv-on-hand">On hand</label>
          <div className="inv-stepper">
            <button type="button" aria-label="Decrease on hand" disabled={!canDecrease} onClick={() => onStep(-1)}>−</button>
            <input
              id="inv-on-hand"
              inputMode="numeric"
              value={draft.onHand}
              onChange={(event) => onChange('onHand', event.target.value)}
            />
            <button type="button" aria-label="Increase on hand" onClick={() => onStep(1)}>+</button>
          </div>
          {errors.onHand && <span className="inv-error" role="alert">{errors.onHand}</span>}
        </div>
        {!isNew && (
          <div>
            <span className="inv-label">Held for orders</span>
            <strong className="inv-held">{cut.held}</strong>
          </div>
        )}
      </div>

      <div className="inv-panel-pair">
        <div>
          <label htmlFor="inv-price">Price / lb</label>
          <input
            id="inv-price"
            inputMode="decimal"
            value={draft.pricePerPound}
            onChange={(event) => onChange('pricePerPound', event.target.value)}
          />
          {errors.pricePerPound && <span className="inv-error" role="alert">{errors.pricePerPound}</span>}
        </div>
        <div>
          <label htmlFor="inv-weight">Lb / pkg</label>
          <input
            id="inv-weight"
            inputMode="decimal"
            value={draft.poundsPerPackage}
            onChange={(event) => onChange('poundsPerPackage', event.target.value)}
          />
          {errors.poundsPerPackage && <span className="inv-error" role="alert">{errors.poundsPerPackage}</span>}
        </div>
      </div>

      <label className="inv-toggle">
        <span>Live on shop<small>Off = draft, hidden from shoppers</small></span>
        <input type="checkbox" checked={draft.isLive} onChange={(event) => onChange('isLive', event.target.checked)} />
      </label>
      <label className="inv-toggle">
        <span>Feature on shop<small>Appears as Farmer's pick</small></span>
        <input type="checkbox" checked={draft.isFeatured} onChange={(event) => onChange('isFeatured', event.target.checked)} />
      </label>

      {saveError && <p className="inv-error" role="alert">{saveError}</p>}

      {confirmDiscard ? (
        <div className="inv-discard" role="alertdialog" aria-label="Discard your changes?">
          <p>Discard your changes?</p>
          <button type="button" onClick={onDiscard}>Discard</button>
          <button type="button" onClick={onKeep}>Keep editing</button>
        </div>
      ) : (
        <button type="button" className="inv-save" disabled={saving} onClick={onSave}>
          {saving ? 'Saving…' : 'Save changes'}
        </button>
      )}
    </aside>
  )
}