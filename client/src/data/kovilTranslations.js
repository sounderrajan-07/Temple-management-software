/**
 * Bilingual English + Tamil dictionary for the Kovil Seva public/devotee shell.
 * Contains shell, navigation, controls, status badges, and generic UI states only
 * (zero invented temple statistics, reviews, addresses, or phone numbers).
 */
export const KOVIL_TRANSLATIONS = {
  en: {
    'brand.platform': 'TempleOS',
    'brand.subtitle': 'Kovil Seva',
    'a11y.skip_to_main': 'Skip to main content',
    'a11y.primary_nav': 'Primary navigation',
    'a11y.language_switcher': 'Language',
    'a11y.theme_switcher': 'Appearance theme',
    'a11y.close_dialog': 'Close dialog',

    'nav.home': 'Home',
    'nav.sevas': 'Sevas',
    'nav.bookings': 'My bookings',
    'nav.donate': 'Donate',
    'nav.profile': 'Profile',

    'header.book_seva': 'Book Seva',
    'header.lang_en': 'EN',
    'header.lang_ta': 'தமிழ்',

    'theme.sandal': 'Sandal',
    'theme.night': 'Temple Night',
    'theme.switch_to_night': 'Switch to Temple Night theme',
    'theme.switch_to_sandal': 'Switch to Sandal theme',

    'footer.portal_links': 'Quick Links',
    'footer.admin_portal': 'Temple Admin',
    'footer.legacy_mobile': 'Devotee App',
    'footer.powered_by': 'Powered by TempleOS',
    'footer.timings_label': 'Temple timings',

    'common.loading': 'Loading…',
    'common.retry': 'Try again',
    'common.cancel': 'Cancel',
    'common.keep': 'Keep',
    'common.confirm': 'Confirm',
    'common.close': 'Close',
    'common.back': 'Back',
    'common.save': 'Save',
    'common.print': 'Print',
    'common.sign_in': 'Sign in',
    'common.sign_out': 'Sign out',
    'common.learn_more': 'Learn more',
    'common.view_all': 'View all',

    'state.empty_title': 'Nothing to show yet',
    'state.empty_body': 'Updates from the temple office will appear here.',
    'state.error_title': 'Could not load details',
    'state.error_body': 'Please check your connection and try again.',
    'state.loading_title': 'Loading temple details',

    'availability.available': 'Available',
    'availability.limited': 'Few slots left',
    'availability.soldOut': 'Sold out',
    'availability.festivalOnly': 'Festival only',
    'availability.pending': 'Pending',

    'status.confirmed': 'Confirmed',
    'status.pending': 'Pending payment',
    'status.completed': 'Completed',
    'status.cancelled': 'Cancelled',
    'status.failed': 'Failed',
    'status.waitlist': 'Waitlisted',
    'status.no_show': 'No show',
    'status.refunded': 'Refunded',
  },
  ta: {
    'brand.platform': 'TempleOS',
    'brand.subtitle': 'கோவில் சேவை',
    'a11y.skip_to_main': 'முக்கிய உள்ளடக்கத்திற்குச் செல்லவும்',
    'a11y.primary_nav': 'முதன்மை வழிசெலுத்தல்',
    'a11y.language_switcher': 'மொழி',
    'a11y.theme_switcher': 'தோற்ற வடிவம்',
    'a11y.close_dialog': 'உரையாடலை மூடு',

    'nav.home': 'முகப்பு',
    'nav.sevas': 'சேவைகள்',
    'nav.bookings': 'என் பதிவுகள்',
    'nav.donate': 'நன்கொடை',
    'nav.profile': 'சுயவிவரம்',

    'header.book_seva': 'சேவை முன்பதிவு',
    'header.lang_en': 'EN',
    'header.lang_ta': 'தமிழ்',

    'theme.sandal': 'சந்தனம்',
    'theme.night': 'கோவில் இரவு',
    'theme.switch_to_night': 'கோவில் இரவு வண்ணத்திற்கு மாறவும்',
    'theme.switch_to_sandal': 'சந்தன வண்ணத்திற்கு மாறவும்',

    'footer.portal_links': 'விரைவு இணைப்புகள்',
    'footer.admin_portal': 'கோவில் நிர்வாகம்',
    'footer.legacy_mobile': 'பக்தர் செயலி',
    'footer.powered_by': 'TempleOS வழங்குகிறது',
    'footer.timings_label': 'தரிசன நேரம்',

    'common.loading': 'ஏற்றப்படுகிறது…',
    'common.retry': 'மீண்டும் முயற்சி செய்',
    'common.cancel': 'ரத்து செய்',
    'common.keep': 'வைத்திரு',
    'common.confirm': 'உறுதி செய்',
    'common.close': 'மூடு',
    'common.back': 'பின்செல்',
    'common.save': 'சேமி',
    'common.print': 'அச்சிடு',
    'common.sign_in': 'உள்நுழைக',
    'common.sign_out': 'வெளியேறு',
    'common.learn_more': 'மேலும் அறிக',
    'common.view_all': 'அனைத்தும் காண்க',

    'state.empty_title': 'தற்போது தகவல் இல்லை',
    'state.empty_body': 'கோவில் அலுவலக புதுப்பிப்புகள் இங்கே தோன்றும்.',
    'state.error_title': 'விவரங்களை ஏற்ற முடியவில்லை',
    'state.error_body': 'இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
    'state.loading_title': 'கோவில் விவரங்கள் ஏற்றப்படுகின்றன',

    'availability.available': 'கிடைக்கும்',
    'availability.limited': 'குறைந்த இடங்களே உள்ளன',
    'availability.soldOut': 'நிரம்பியது',
    'availability.festivalOnly': 'திருவிழா சிறப்பு',
    'availability.pending': 'நிலுவையில்',

    'status.confirmed': 'உறுதியானது',
    'status.pending': 'கட்டணம் நிலுவையில்',
    'status.completed': 'நிறைவடைந்தது',
    'status.cancelled': 'ரத்து செய்யப்பட்டது',
    'status.failed': 'தோல்வியுற்றது',
    'status.waitlist': 'காத்திருப்புப் பட்டியல்',
    'status.no_show': 'வருகை இல்லை',
    'status.refunded': 'திரும்ப வழங்கப்பட்டது',
  },
};

export function createKovilTranslator(lang = 'en') {
  const dict = KOVIL_TRANSLATIONS[lang === 'ta' ? 'ta' : 'en'];
  return (key, fallback) => dict[key] || KOVIL_TRANSLATIONS.en[key] || fallback || key;
}
