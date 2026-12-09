export function toWhatsAppUrl(phone, message) {
  const digits = String(phone || '').replace(/\D/g, '');
  const international = digits.startsWith('0')
    ? `62${digits.slice(1)}`
    : digits.startsWith('8')
      ? `62${digits}`
      : digits.startsWith('62')
        ? digits
        : '';
  if (international.length < 10 || international.length > 15) return null;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
}
