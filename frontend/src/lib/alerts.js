import Swal from 'sweetalert2'

const BTN = 'rounded-md px-3.5 py-2 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ink/20'

// SweetAlert2 restyled to match the app (palette colours, so it follows light/dark mode):
// everything left-aligned in one column, buttons on the right, the app's drop-in.
const classes = (tone) => ({
  popup: 'rounded-xl! border! border-line! bg-surface! p-6! shadow-xl! text-left!',
  title: 'text-[15px]! leading-snug! font-semibold! text-ink! p-0! text-left!',
  htmlContainer: 'text-[13px]! leading-relaxed! text-muted! m-0! mt-1.5! p-0! text-left!',
  actions: 'gap-2! mt-6! mb-0! justify-end! w-full! p-0!',
  confirmButton: `${BTN} ${tone === 'danger' ? 'bg-red-600 text-white hover:bg-red-700' : 'bg-ink text-on-ink hover:opacity-85'}`,
  cancelButton: `${BTN} border border-line text-ink hover:bg-hover`,
})

// Shared by every dialog: width, the side panels' backdrop shade, and drop-in / drop-out.
const BASE = {
  width: 420,
  buttonsStyling: false,
  reverseButtons: true,
  showClass: { popup: 'drop-in', backdrop: 'swal2-backdrop-show' },
  hideClass: { popup: 'drop-out', backdrop: 'swal2-backdrop-hide' },
}

// Ask before doing something. Resolves true when confirmed.
// tone: 'default' (black button) or 'danger' (red button, for deletes).
export async function confirm({ title, text, confirmText = 'Confirm', tone = 'default' }) {
  const result = await Swal.fire({
    ...BASE,
    title,
    text,
    showCancelButton: true,
    confirmButtonText: confirmText,
    focusCancel: tone === 'danger',
    customClass: classes(tone),
  })
  return result.isConfirmed
}

// Ask for one line of text. Resolves the trimmed text, or null when cancelled or empty.
// optional: an empty answer resolves '' (only Cancel resolves null); text: a line under the title.
export async function promptText({ title, text, label, value = '', confirmText = 'Save', maxLength = 80, optional = false, placeholder }) {
  const result = await Swal.fire({
    ...BASE,
    title,
    text,
    inputPlaceholder: placeholder,
    input: 'text',
    inputValue: value,
    inputAttributes: { maxlength: maxLength, 'aria-label': label },
    showCancelButton: true,
    confirmButtonText: confirmText,
    customClass: {
      ...classes('default'),
      input: 'w-full! m-0! mt-4! rounded-md! border! border-line! bg-surface! px-3! py-2! text-[13px]! text-ink! shadow-none! outline-none! focus:border-subtle!',
    },
  })
  return result.isConfirmed ? result.value?.trim() || (optional ? '' : null) : null
}

export { Swal }
