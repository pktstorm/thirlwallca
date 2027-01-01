import { useState, useEffect, useCallback, useRef, useMemo } from "react"
import { X, TreePine, Loader2, CheckCircle, Plus, Trash2 } from "lucide-react"
import { api, getErrorMessage } from "../../lib/api"
import { toPlace } from "../../lib/place"
import { PersonSuggestions } from "./PersonSuggestions"
import { Modal, ModalClose, ModalTitle } from "../ui/modal"

interface ExistingPerson {
  id: string
  label: string
}

interface AddMemberModalProps {
  open: boolean
  onClose: () => void
  onCreated: () => void
  existingPersons: ExistingPerson[]
  defaultConnectTo?: string | null
  /** How the new person relates to `defaultConnectTo` */
  defaultRelationship?: RelationshipType
}

type Gender = "male" | "female" | "other" | "unknown"
export type RelationshipType = "parent" | "child" | "spouse"

interface RelationshipEntry {
  connectTo: string
  relationshipType: RelationshipType
  marriageDate: string
  marriageApprox: boolean
}

interface FormState {
  firstName: string
  middleName: string
  lastName: string
  gender: Gender
  birthDate: string
  birthDateApprox: boolean
  deathDate: string
  deathDateApprox: boolean
  isLiving: boolean
  nicknames: string
  birthCity: string
  birthRegion: string
  birthCountry: string
}

const initialFormState: FormState = {
  firstName: "",
  middleName: "",
  lastName: "",
  gender: "unknown",
  birthDate: "",
  birthDateApprox: false,
  deathDate: "",
  deathDateApprox: false,
  isLiving: true,
  nicknames: "",
  birthCity: "",
  birthRegion: "",
  birthCountry: "",
}

function makeRelationshipEntry(connectTo = "", relationshipType: RelationshipType = "child"): RelationshipEntry {
  return { connectTo, relationshipType, marriageDate: "", marriageApprox: false }
}

// ── Typeahead combobox for person selection ──

function PersonCombobox({
  persons,
  value,
  onChange,
}: {
  persons: ExistingPerson[]
  value: string
  onChange: (id: string) => void
}) {
  const [query, setQuery] = useState("")
  const [isOpen, setIsOpen] = useState(false)
  const [highlightIndex, setHighlightIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const selectedPerson = useMemo(
    () => persons.find((p) => p.id === value) ?? null,
    [persons, value],
  )

  const filtered = useMemo(() => {
    if (!query.trim()) return persons
    const q = query.toLowerCase()
    return persons.filter((p) => p.label.toLowerCase().includes(q))
  }, [persons, query])

  // Reset highlight when filtered list changes
  useEffect(() => {
    setHighlightIndex(0)
  }, [filtered.length])

  // Scroll highlighted item into view
  useEffect(() => {
    if (!isOpen || !listRef.current) return
    const item = listRef.current.children[highlightIndex] as HTMLElement | undefined
    item?.scrollIntoView({ block: "nearest" })
  }, [highlightIndex, isOpen])

  // Close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClick)
    return () => document.removeEventListener("mousedown", handleClick)
  }, [])

  function handleSelect(person: ExistingPerson) {
    onChange(person.id)
    setQuery("")
    setIsOpen(false)
  }

  function handleClear() {
    onChange("")
    setQuery("")
    setIsOpen(false)
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        e.preventDefault()
        setIsOpen(true)
      }
      return
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault()
        setHighlightIndex((i) => Math.min(i + 1, filtered.length - 1))
        break
      case "ArrowUp":
        e.preventDefault()
        setHighlightIndex((i) => Math.max(i - 1, 0))
        break
      case "Enter":
        e.preventDefault()
        if (filtered[highlightIndex]) {
          handleSelect(filtered[highlightIndex])
        }
        break
      case "Escape":
        e.preventDefault()
        e.stopPropagation()
        setIsOpen(false)
        break
    }
  }

  // If a person is selected, show a pill; otherwise show the search input
  if (selectedPerson) {
    return (
      <div className="flex items-center gap-2 w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-1.5 px-3">
        <span className="flex-1 text-sm text-earth-900 dark:text-dark-text truncate">
          {selectedPerson.label}
        </span>
        <button aria-label="Choose someone else"
          type="button"
          onClick={handleClear}
          className="p-0.5 rounded hover:bg-sage-100 dark:hover:bg-dark-surface text-sage-400 hover:text-earth-900 dark:hover:text-dark-text transition-colors shrink-0"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    )
  }

  return (
    <div ref={containerRef} className="relative">
      <input aria-label="Search by name"
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setIsOpen(true)
          setHighlightIndex(0)
        }}
        onFocus={() => setIsOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder="Search by name..."
        className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2 px-3 text-sm dark:text-dark-text dark:placeholder:text-dark-text-muted focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
      />
      {isOpen && (
        <ul
          ref={listRef}
          className="absolute z-50 mt-1 w-full max-h-48 overflow-y-auto rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-card shadow-lg"
        >
          <li>
            <button
              type="button"
              onClick={handleClear}
              className={`w-full text-left px-3 py-2 text-sm text-sage-400 dark:text-dark-text-muted hover:bg-sage-50 dark:hover:bg-dark-surface ${
                highlightIndex === 0 && filtered.length === 0
                  ? "bg-sage-50 dark:bg-dark-surface"
                  : ""
              }`}
            >
              None (no relationship)
            </button>
          </li>
          {filtered.length === 0 && query.trim() && (
            <li className="px-3 py-2 text-sm text-sage-400 dark:text-dark-text-muted">
              No matches
            </li>
          )}
          {filtered.map((person, i) => (
            <li key={person.id}>
              <button
                type="button"
                onClick={() => handleSelect(person)}
                className={`w-full text-left px-3 py-2 text-sm transition-colors ${
                  i === highlightIndex
                    ? "bg-primary/10 text-primary-dark dark:text-primary"
                    : "text-earth-900 dark:text-dark-text hover:bg-sage-50 dark:hover:bg-dark-surface"
                }`}
              >
                {person.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function AddMemberModal({
  open,
  onClose,
  onCreated,
  existingPersons,
  defaultConnectTo,
  defaultRelationship,
}: AddMemberModalProps) {
  const [form, setForm] = useState<FormState>(initialFormState)
  const [relationships, setRelationships] = useState<RelationshipEntry[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)
  // What an earlier attempt managed to save
  const saved = useRef<{ id: string; connected: Set<RelationshipEntry> } | null>(null)
  const dirty = !success && JSON.stringify(form) !== JSON.stringify(initialFormState)

  // Reset form when modal opens
  useEffect(() => {
    if (open) {
      setForm(initialFormState)
      saved.current = null
      setRelationships(
        defaultConnectTo
          ? [makeRelationshipEntry(defaultConnectTo, defaultRelationship)]
          : [makeRelationshipEntry()],
      )
      setErrors({})
      setApiError(null)
      setSubmitting(false)
      setSuccess(false)
    }
  }, [open, defaultConnectTo, defaultRelationship])

  const updateRelationship = useCallback(
    (index: number, field: keyof RelationshipEntry, value: string | boolean) => {
      setRelationships((prev) =>
        prev.map((r, i) => (i === index ? { ...r, [field]: value } : r)),
      )
    },
    [],
  )

  const addRelationship = useCallback(() => {
    setRelationships((prev) => [...prev, makeRelationshipEntry()])
  }, [])

  const removeRelationship = useCallback((index: number) => {
    setRelationships((prev) => prev.filter((_, i) => i !== index))
  }, [])

  const updateField = useCallback(
    <K extends keyof FormState>(field: K, value: FormState[K]) => {
      setForm((prev) => ({ ...prev, [field]: value }))
      setErrors((prev) => {
        const next = { ...prev }
        delete next[field]
        return next
      })
    },
    []
  )

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {}
    if (!form.firstName.trim()) {
      newErrors.firstName = "First name is required"
    }
    if (!form.lastName.trim()) {
      newErrors.lastName = "Last name is required"
    }
    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validate()) return

    setSubmitting(true)
    setApiError(null)

    try {
      // 1. Create the person
      const personPayload: Record<string, unknown> = {
        first_name: form.firstName.trim(),
        middle_name: form.middleName.trim() || null,
        last_name: form.lastName.trim(),
        gender: form.gender,
        birth_date: form.birthDate || null,
        birth_date_approx: form.birthDateApprox,
        death_date: form.isLiving ? null : form.deathDate || null,
        death_date_approx: form.isLiving ? false : form.deathDateApprox,
        is_living: form.isLiving,
        nicknames: form.nicknames.trim() || null,
      }

      personPayload.birth_place = toPlace(form.birthCity, form.birthRegion, form.birthCountry)

      // Saving again after a connection failed must not add them twice
      if (saved.current) {
        await api.put(`/persons/${saved.current.id}`, personPayload)
      } else {
        const { data } = await api.post<{ id: string }>("/persons", personPayload)
        saved.current = { id: data.id, connected: new Set() }
      }
      const { id: newPersonId, connected } = saved.current

      // 2. Create all relationships
      for (const rel of relationships) {
        if (!rel.connectTo || connected.has(rel)) continue

        let relationshipPayload: Record<string, unknown>

        switch (rel.relationshipType) {
          case "parent":
            relationshipPayload = {
              person_id: rel.connectTo,
              related_person_id: newPersonId,
              relationship: "parent_child",
            }
            break
          case "child":
            relationshipPayload = {
              person_id: newPersonId,
              related_person_id: rel.connectTo,
              relationship: "parent_child",
            }
            break
          case "spouse":
            relationshipPayload = {
              person_id: newPersonId,
              related_person_id: rel.connectTo,
              relationship: "spouse",
              marriage_date: rel.marriageDate || null,
              marriage_date_approx: rel.marriageApprox,
            }
            break
        }

        await api.post("/relationships", relationshipPayload)
        connected.add(rel)
      }

      // 3. Show success briefly, then close
      setSuccess(true)
      setTimeout(() => {
        onCreated()
        onClose()
      }, 800)
    } catch (err: unknown) {
      const reason = getErrorMessage(err, "Please try again.")
      setApiError(
        saved.current
          ? `${form.firstName} was added, but not connected to the family yet. ${reason}`
          : `They weren't added. ${reason}`,
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (!open) return null

  return (
    <Modal onClose={onClose} dirty={dirty} className="max-w-lg p-5 sm:p-8">
        {/* Close button */}
        <ModalClose aria-label="Close"
          className="absolute top-4 right-4 p-1.5 rounded-lg hover:bg-sage-100 dark:hover:bg-dark-surface text-sage-400 dark:text-dark-text-muted hover:text-earth-900 dark:hover:text-dark-text transition-colors">
            <X className="h-5 w-5" />
          </ModalClose>

        {/* Header */}
        <div className="flex items-center gap-3 mb-6">
          <div className="bg-primary/10 rounded-lg p-2">
            <TreePine className="h-5 w-5 text-primary-dark dark:text-primary" />
          </div>
          <ModalTitle className="text-xl font-bold text-earth-900 dark:text-dark-text">
            Add Family Member
          </ModalTitle>
        </div>

        {/* Success state */}
        {success && (
          <div className="flex flex-col items-center justify-center py-12 gap-3">
            <CheckCircle className="h-12 w-12 text-primary-dark dark:text-primary" />
            <p className="text-lg font-semibold text-earth-900 dark:text-dark-text">
              Member added!
            </p>
          </div>
        )}

        {/* Form */}
        {!success && (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Name row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="add-member-modal-first-name" className="block text-sm font-medium text-gray-700 dark:text-dark-text mb-1.5">
                  First Name <span className="text-red-700 dark:text-red-400">*</span>
                </label>
                <input id="add-member-modal-first-name"
                  type="text"
                  value={form.firstName}
                  onChange={(e) => updateField("firstName", e.target.value)}
                  className={`w-full rounded-lg border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text dark:placeholder:text-dark-text-muted focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors ${
                    errors.firstName ? "border-red-400" : "border-gray-200 dark:border-dark-border"
                  }`}
                  placeholder="John"
                />
                {errors.firstName && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {errors.firstName}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="add-member-modal-middle-name" className="block text-sm font-medium text-gray-700 dark:text-dark-text mb-1.5">
                  Middle Name
                </label>
                <input id="add-member-modal-middle-name"
                  type="text"
                  value={form.middleName}
                  onChange={(e) => updateField("middleName", e.target.value)}
                  className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text dark:placeholder:text-dark-text-muted focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
                  placeholder="William"
                />
              </div>
              <div>
                <label htmlFor="add-member-modal-last-name" className="block text-sm font-medium text-gray-700 dark:text-dark-text mb-1.5">
                  Last Name <span className="text-red-700 dark:text-red-400">*</span>
                </label>
                <input id="add-member-modal-last-name"
                  type="text"
                  value={form.lastName}
                  onChange={(e) => updateField("lastName", e.target.value)}
                  className={`w-full rounded-lg border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text dark:placeholder:text-dark-text-muted focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors ${
                    errors.lastName ? "border-red-400" : "border-gray-200 dark:border-dark-border"
                  }`}
                  placeholder="Thirlwall"
                />
                {errors.lastName && (
                  <p className="mt-1 text-xs text-red-700 dark:text-red-400">
                    {errors.lastName}
                  </p>
                )}
              </div>
            </div>

            {/* Smart suggestions */}
            <PersonSuggestions
              firstName={form.firstName}
              lastName={form.lastName}
              birthYear={form.birthDate ? parseInt(form.birthDate.split("-")[0]!) : null}
              onSelectExisting={(personId) => {
                // Add this person to the first relationship slot instead of creating new
                if (relationships.length > 0) {
                  const updated = [...relationships]
                  updated[0] = { ...updated[0]!, connectTo: personId }
                  setRelationships(updated)
                }
                // Close modal and notify
                onClose()
              }}
            />

            {/* Gender */}
            <div>
              <label htmlFor="add-member-modal-gender" className="block text-sm font-medium text-gray-700 dark:text-dark-text mb-1.5">
                Gender
              </label>
              <select id="add-member-modal-gender"
                value={form.gender}
                onChange={(e) => updateField("gender", e.target.value as Gender)}
                className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
                <option value="unknown">Unknown</option>
              </select>
            </div>

            {/* Birth Date */}
            <div>
              <label htmlFor="add-member-modal-birth-date" className="block text-sm font-medium text-gray-700 dark:text-dark-text mb-1.5">
                Birth Date
              </label>
              <input id="add-member-modal-birth-date"
                type="date"
                value={form.birthDate}
                onChange={(e) => updateField("birthDate", e.target.value)}
                className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
              />
              <label className="mt-2 flex items-center gap-2 text-sm text-gray-600 dark:text-dark-text-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.birthDateApprox}
                  onChange={(e) =>
                    updateField("birthDateApprox", e.target.checked)
                  }
                  className="rounded border-gray-300 dark:border-dark-border text-primary-dark dark:text-primary focus:ring-primary-dark/20 dark:bg-dark-surface"
                />
                Approximate date
              </label>
            </div>

            {/* Birth Place */}
            <div>
              <label htmlFor="add-member-modal-birth-place" className="block text-sm font-medium text-gray-700 dark:text-dark-text mb-1.5">
                Birth Place
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input id="add-member-modal-birth-place"
                  type="text"
                  value={form.birthCity}
                  onChange={(e) => updateField("birthCity", e.target.value)}
                  className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text dark:placeholder:text-dark-text-muted focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
                  placeholder="City"
                />
                <input aria-label="State/Province"
                  type="text"
                  value={form.birthRegion}
                  onChange={(e) => updateField("birthRegion", e.target.value)}
                  className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text dark:placeholder:text-dark-text-muted focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
                  placeholder="State/Province"
                />
                <input aria-label="Country"
                  type="text"
                  value={form.birthCountry}
                  onChange={(e) => updateField("birthCountry", e.target.value)}
                  className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text dark:placeholder:text-dark-text-muted focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
                  placeholder="Country"
                />
              </div>
            </div>

            {/* Nicknames */}
            <div>
              <label htmlFor="add-member-modal-nicknames" className="block text-sm font-medium text-gray-700 dark:text-dark-text mb-1.5">
                Nicknames
              </label>
              <input id="add-member-modal-nicknames"
                type="text"
                value={form.nicknames}
                onChange={(e) => updateField("nicknames", e.target.value)}
                className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text dark:placeholder:text-dark-text-muted focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
                placeholder="e.g. Jack, JT (comma-separated)"
              />
            </div>

            {/* Is Living */}
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-dark-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isLiving}
                  onChange={(e) => updateField("isLiving", e.target.checked)}
                  className="rounded border-gray-300 dark:border-dark-border text-primary-dark dark:text-primary focus:ring-primary-dark/20 dark:bg-dark-surface"
                />
                Is Living
              </label>
            </div>

            {/* Death Date (hidden if living) */}
            {!form.isLiving && (
              <div>
                <label htmlFor="add-member-modal-death-date" className="block text-sm font-medium text-gray-700 dark:text-dark-text mb-1.5">
                  Death Date
                </label>
                <input id="add-member-modal-death-date"
                  type="date"
                  value={form.deathDate}
                  onChange={(e) => updateField("deathDate", e.target.value)}
                  className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2.5 px-4 text-sm dark:text-dark-text focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
                />
                <label className="mt-2 flex items-center gap-2 text-sm text-gray-600 dark:text-dark-text-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.deathDateApprox}
                    onChange={(e) =>
                      updateField("deathDateApprox", e.target.checked)
                    }
                    className="rounded border-gray-300 dark:border-dark-border text-primary-dark dark:text-primary focus:ring-primary-dark/20 dark:bg-dark-surface"
                  />
                  Approximate date
                </label>
              </div>
            )}

            {/* Divider */}
            <div className="border-t border-gray-100 dark:border-dark-border pt-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-earth-900 dark:text-dark-text">
                  Relationships
                </h3>
                <button
                  type="button"
                  onClick={addRelationship}
                  className="flex items-center gap-1 text-xs font-medium text-primary-dark dark:text-primary hover:text-primary-dark dark:hover:text-primary transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>

              <div className="space-y-4">
                {relationships.map((rel, index) => (
                  <div
                    key={index}
                    className="relative rounded-lg border border-gray-100 dark:border-dark-border bg-gray-50/50 dark:bg-dark-surface/50 p-3 space-y-3"
                  >
                    {relationships.length > 1 && (
                      <button aria-label="Remove this connection"
                        type="button"
                        onClick={() => removeRelationship(index)}
                        className="absolute top-2 right-2 p-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-sage-400 hover:text-red-500 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {/* Connect to */}
                    <div>
                      <label className="block text-xs font-medium text-gray-600 dark:text-dark-text-muted mb-1">
                        Connect to
                      </label>
                      <PersonCombobox
                        persons={existingPersons}
                        value={rel.connectTo}
                        onChange={(id) =>
                          updateRelationship(index, "connectTo", id)
                        }
                      />
                    </div>

                    {/* Relationship type (only when connected) */}
                    {rel.connectTo && (
                      <>
                        <div>
                          <label htmlFor="add-member-modal-relationship" className="block text-xs font-medium text-gray-600 dark:text-dark-text-muted mb-1">
                            Relationship
                          </label>
                          <select id="add-member-modal-relationship"
                            value={rel.relationshipType}
                            onChange={(e) =>
                              updateRelationship(
                                index,
                                "relationshipType",
                                e.target.value as RelationshipType,
                              )
                            }
                            className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2 px-3 text-sm dark:text-dark-text focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
                          >
                            <option value="parent">
                              Parent of selected person
                            </option>
                            <option value="child">
                              Child of selected person
                            </option>
                            <option value="spouse">
                              Spouse of selected person
                            </option>
                          </select>
                        </div>

                        {/* Marriage date (only for spouse) */}
                        {rel.relationshipType === "spouse" && (
                          <div>
                            <label htmlFor="add-member-modal-marriage-date" className="block text-xs font-medium text-gray-600 dark:text-dark-text-muted mb-1">
                              Marriage Date
                            </label>
                            <input id="add-member-modal-marriage-date"
                              type="date"
                              value={rel.marriageDate}
                              onChange={(e) =>
                                updateRelationship(
                                  index,
                                  "marriageDate",
                                  e.target.value,
                                )
                              }
                              className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-2 px-3 text-sm dark:text-dark-text focus:border-primary-dark focus:ring-2 focus:ring-primary-dark/20 focus:outline-none transition-colors"
                            />
                            <label className="mt-2 flex items-center gap-2 text-xs text-sage-600 dark:text-dark-text-muted">
                              <input type="checkbox" checked={rel.marriageApprox} onChange={(e) => updateRelationship(index, "marriageApprox", e.target.checked)} />
                              Approximate date
                            </label>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* API error */}
            {apiError && (
              <div className="rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
                {apiError}
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center gap-3 pt-2">
              <ModalClose
                type="button"
                disabled={submitting}
                className="flex-1 border border-gray-200 dark:border-dark-border rounded-lg py-2.5 font-medium text-gray-600 dark:text-dark-text-muted hover:bg-gray-50 dark:hover:bg-dark-surface transition-colors disabled:opacity-50"
              >
                Cancel
              </ModalClose>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 flex items-center justify-center gap-2 bg-primary-dark text-white rounded-lg py-2.5 font-semibold hover:bg-primary hover:text-gray-900 transition-colors disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  "Add Member"
                )}
              </button>
            </div>
          </form>
        )}
    </Modal>
  )
}
