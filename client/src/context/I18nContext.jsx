import { createContext, useContext, useState, useEffect, useCallback } from 'react';

const I18nContext = createContext(null);

const TRANSLATIONS = {
  en: {
    // Portals & Sidebar Groups
    'portal.temple_admin': 'Temple Admin',
    'portal.public_website': 'Public Temple Site',
    'portal.devotee_mobile': 'Kovil Seva Portal',
    'portal.super_admin': 'Super Admin',
    'nav.group.daily': 'Daily',
    'nav.group.manage': 'Manage',
    'nav.group.finance': 'Finance',
    'nav.group.communicate': 'Communicate',
    'nav.group.settings': 'Settings',

    // Navigation Items
    'nav.overview': 'Overview',
    'nav.counter_pos': 'Counter Booking',
    'nav.devotees': 'Devotees',
    'nav.poojas_services': 'Poojas & Services',
    'nav.bookings': 'Booking Calendar',
    'nav.donations': 'Donations',
    'nav.finance_ledger': 'Finance & Ledger',
    'nav.festivals': 'Festivals & Events',
    'nav.communications': 'Communication Hub',
    'nav.roles_permissions': 'Roles & RBAC',
    'nav.support': 'Platform Support',
    'nav.settings': 'Settings',
    'nav.priests_staff': 'Priests & Staff',
    'nav.annadhanam': 'Annadhanam',
    'nav.inventory': 'Inventory & Assets',
    'nav.website_mobile': 'Website & Mobile',
    'nav.reports': 'Reports Centre',

    // Header & Auth
    'header.language': 'Language',
    'header.switch_portal': 'Switch Portal',
    'header.sign_in': 'Sign In',
    'header.sign_out': 'Sign Out',
    'header.search_placeholder': 'Search devotees, bookings, poojas...',
    'header.notifications': 'Notifications',
    'header.no_notifications': 'All caught up — no pending alerts',
    'header.density': 'Table Density',
    'header.density_comfortable': 'Comfortable',
    'header.density_compact': 'Compact',
    'header.collapse_sidebar': 'Collapse sidebar',
    'header.expand_sidebar': 'Expand sidebar',
    'header.open_menu': 'Open menu',
    'header.account_menu': 'Account menu',
    'header.quick': 'Quick',
    'header.sign_in_required': 'Sign In Required',

    // Common Actions & Labels
    'common.search': 'Search',
    'common.filter': 'Filter',
    'common.add': 'Add',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.edit': 'Edit',
    'common.delete': 'Delete',
    'common.export': 'Export',
    'common.print': 'Print Receipt',
    'common.refresh': 'Refresh',
    'common.loading': 'Loading temple operations...',
    'common.no_data': 'No records found',
    'common.actions': 'Actions',
    'common.status': 'Status',
    'common.date': 'Date',
    'common.amount': 'Amount',
    'common.all': 'All',

    // Status Badges (Canonical Colour Language)
    'status.confirmed': 'Confirmed',
    'status.pending': 'Pending',
    'status.completed': 'Completed',
    'status.cancelled': 'Cancelled',
    'status.rejected': 'Rejected',
    'status.live': 'Live',
    'status.draft': 'Draft',
    'status.active': 'Active',
    'status.inactive': 'Inactive',

    // Overview Screen
    'overview.title': 'Temple Operations Overview',
    'overview.subtitle': 'Real-time snapshot of bookings, trust ledger, staff & devotee queries',
    'overview.primary_cta': 'New Counter Booking',
    'overview.secondary_cta': 'Broadcast Update',
    'overview.kpi.bookings': "Today's Bookings",
    'overview.kpi.devotees': 'Registered Devotees',
    'overview.kpi.income': 'Total Income',
    'overview.kpi.balance': 'Net Trust Balance',
    'overview.kpi.queries': 'Open Devotee Queries',
    'overview.vs_yesterday': 'vs yesterday',
    'overview.last_7_days': 'last 7 days',
    'overview.upcoming_poojas': 'Upcoming Poojas (Today & Tomorrow)',
    'overview.view_calendar': 'View Calendar',
    'overview.upcoming_festivals': 'Upcoming Festivals',
    'overview.manage': 'Manage',
    'overview.staff_on_duty': 'Staff & Priests On Duty',
    'overview.recent_ledger': 'Recent Trust Ledger Entries',
    'overview.full_ledger': 'Full Ledger',

    // Counter POS Screen
    'counter.title': 'Fast Counter Booking',
    'counter.subtitle': 'Touch-ready 3-step counter POS with automatic Trust Ledger entry & receipt',
    'counter.shortcuts': 'Shortcuts: F2 Search • F4 Poojas • Ctrl+Enter Confirm',
    'counter.step1': '1. Devotee Details',
    'counter.step2': '2. Pooja & Time Slot',
    'counter.step3': '3. Payment & Receipt',
    'counter.search_devotee': 'Search name, phone or gotra...',
    'counter.full_name': 'Devotee Full Name',
    'counter.phone': 'Mobile Number (+91...)',
    'counter.gotra': 'Gotra',
    'counter.nakshatra': 'Nakshatra',
    'counter.date': 'Booking Date',
    'counter.time_slot': 'Time Slot',
    'counter.payment_mode': 'Payment Mode',
    'counter.sankalpa_notes': 'Sankalpa Notes (family names, occasion...)',
    'counter.summary': 'Booking Summary',
    'counter.devotee_label': 'Devotee',
    'counter.seva_label': 'Pooja / Seva',
    'counter.slot_label': 'Date & Slot',
    'counter.total_payable': 'Total Payable',
    'counter.confirm_cta': 'Confirm & Issue Receipt',
    'counter.confirming': 'Confirming...',
    'counter.whatsapp_send': 'Send via WhatsApp',
    'counter.new_booking': 'New Booking',
  },
  ta: {
    // Portals & Sidebar Groups
    'portal.temple_admin': 'கோவில் நிர்வாகம்',
    'portal.public_website': 'பொது இணையதளம்',
    'portal.devotee_mobile': 'கோவில் சேவா தளம்',
    'portal.super_admin': 'சூப்பர் நிர்வாகி',
    'nav.group.daily': 'தினசரி',
    'nav.group.manage': 'நிர்வாகம்',
    'nav.group.finance': 'நிதி',
    'nav.group.communicate': 'தொடர்பு',
    'nav.group.settings': 'அமைப்புகள்',

    // Navigation Items
    'nav.overview': 'முகப்பு',
    'nav.counter_pos': 'கவுண்டர் முன்பதிவு',
    'nav.devotees': 'பக்தர்கள்',
    'nav.poojas_services': 'பூஜை & சேவைகள்',
    'nav.bookings': 'முன்பதிவு பட்டியல்',
    'nav.donations': 'நன்கொடைகள்',
    'nav.finance_ledger': 'நிதி கணக்கு',
    'nav.festivals': 'திருவிழாக்கள்',
    'nav.communications': 'தொடர்பு மையம்',
    'nav.roles_permissions': 'பதவி & அனுமதிகள்',
    'nav.support': 'உதவி மையம்',
    'nav.settings': 'அமைப்புகள்',
    'nav.priests_staff': 'அர்ச்சகர்கள் & பணியாளர்கள்',
    'nav.annadhanam': 'அன்னதானம்',
    'nav.inventory': 'சரக்கு & சொத்துகள்',
    'nav.website_mobile': 'இணையதளம் & செயலி',
    'nav.reports': 'அறிக்கை மையம்',

    // Header & Auth
    'header.language': 'மொழி',
    'header.switch_portal': 'பகுதி மாற்று',
    'header.sign_in': 'உள்நுழைக',
    'header.sign_out': 'வெளியேறு',
    'header.search_placeholder': 'பக்தர்கள், முன்பதிவு, பூஜை தேடுக...',
    'header.notifications': 'அறிவிப்புகள்',
    'header.no_notifications': 'புதிய அறிவிப்புகள் இல்லை',
    'header.density': 'அட்டவணை அடர்த்தி',
    'header.density_comfortable': 'விசாலம்',
    'header.density_compact': 'சுருக்கம்',
    'header.collapse_sidebar': 'பட்டியை சுருக்கு',
    'header.expand_sidebar': 'பட்டியை விரிவாக்கு',
    'header.open_menu': 'மெனு திற',
    'header.account_menu': 'கணக்கு மெனு',
    'header.quick': 'விரைவு',
    'header.sign_in_required': 'உள்நுழைவு தேவை',

    // Common Actions & Labels
    'common.search': 'தேடுக',
    'common.filter': 'வடிகட்டி',
    'common.add': 'சேர்',
    'common.save': 'சேமி',
    'common.cancel': 'ரத்து செய்',
    'common.edit': 'திருத்து',
    'common.delete': 'நீக்கு',
    'common.export': 'ஏற்றுமதி',
    'common.print': 'ரசீது அச்சிடு',
    'common.refresh': 'புதுப்பி',
    'common.loading': 'கோவில் தகவல்கள் ஏற்றப்படுகின்றன...',
    'common.no_data': 'தகவல் இல்லை',
    'common.actions': 'செயல்கள்',
    'common.status': 'நிலை',
    'common.date': 'தேதி',
    'common.amount': 'தொகை',
    'common.all': 'அனைத்தும்',

    // Status Badges
    'status.confirmed': 'உறுதியானது',
    'status.pending': 'நிலுவையில்',
    'status.completed': 'நிறைவடைந்தது',
    'status.cancelled': 'ரத்து',
    'status.rejected': 'நிராகரிப்பு',
    'status.live': 'நேரலை',
    'status.draft': 'வரைவு',
    'status.active': 'செயலில்',
    'status.inactive': 'செயலற்றது',

    // Overview Screen
    'overview.title': 'கோவில் செயல்பாட்டு முகப்பு',
    'overview.subtitle': 'முன்பதிவு, அறக்கட்டளை நிதி, பணியாளர்கள் & பக்தர் கேள்விகள்',
    'overview.primary_cta': 'புதிய கவுண்டர் முன்பதிவு',
    'overview.secondary_cta': 'அறிவிப்பு அனுப்பு',
    'overview.kpi.bookings': 'இன்றைய முன்பதிவுகள்',
    'overview.kpi.devotees': 'பதிவு செய்த பக்தர்கள்',
    'overview.kpi.income': 'மொத்த வருமானம்',
    'overview.kpi.balance': 'நிகர அறக்கட்டளை இருப்பு',
    'overview.kpi.queries': 'திறந்த பக்தர் கேள்விகள்',
    'overview.vs_yesterday': 'நேற்றை விட',
    'overview.last_7_days': 'கடந்த 7 நாட்கள்',
    'overview.upcoming_poojas': 'வரவிருக்கும் பூஜைகள் (இன்று & நாளை)',
    'overview.view_calendar': 'அட்டவணை காண்க',
    'overview.upcoming_festivals': 'வரவிருக்கும் திருவிழாக்கள்',
    'overview.manage': 'நிர்வகி',
    'overview.staff_on_duty': 'பணியில் உள்ள அர்ச்சகர்கள் & ஊழியர்கள்',
    'overview.recent_ledger': 'சமீபத்திய நிதி பதிவுகள்',
    'overview.full_ledger': 'முழு கணக்கு',

    // Counter POS Screen
    'counter.title': 'விரைவு கவுண்டர் முன்பதிவு',
    'counter.subtitle': 'தானியங்கி நிதி பதிவு & உடனடி ரசீதுடன் 3-படி கவுண்டர்',
    'counter.shortcuts': 'குறுக்குவழிகள்: F2 தேடல் • F4 பூஜை • Ctrl+Enter உறுதி',
    'counter.step1': '1. பக்தர் விவரம்',
    'counter.step2': '2. பூஜை & நேரம்',
    'counter.step3': '3. கட்டணம் & ரசீது',
    'counter.search_devotee': 'பெயர், தொலைபேசி, கோத்திரம் தேடுக...',
    'counter.full_name': 'பக்தர் முழுப் பெயர்',
    'counter.phone': 'கைபேசி எண் (+91...)',
    'counter.gotra': 'கோத்திரம்',
    'counter.nakshatra': 'நட்சத்திரம்',
    'counter.date': 'முன்பதிவு தேதி',
    'counter.time_slot': 'நேரம்',
    'counter.payment_mode': 'கட்டண முறை',
    'counter.sankalpa_notes': 'சங்கல்ப குறிப்புகள் (குடும்பப் பெயர்கள்...)',
    'counter.summary': 'முன்பதிவு சுருக்கம்',
    'counter.devotee_label': 'பக்தர்',
    'counter.seva_label': 'பூஜை / சேவை',
    'counter.slot_label': 'தேதி & நேரம்',
    'counter.total_payable': 'செலுத்த வேண்டிய தொகை',
    'counter.confirm_cta': 'உறுதி செய்து ரசீது வழங்கு',
    'counter.confirming': 'உறுதி செய்கிறது...',
    'counter.whatsapp_send': 'வாட்ஸ்அப்பில் அனுப்பு',
    'counter.new_booking': 'புதிய முன்பதிவு',
  },
};

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      const saved = localStorage.getItem('templeos_lang');
      return saved === 'ta' ? 'ta' : 'en';
    } catch {
      return 'en';
    }
  });

  const setLang = useCallback((nextLang) => {
    const normalized = nextLang === 'ta' ? 'ta' : 'en';
    setLangState(normalized);
    try {
      localStorage.setItem('templeos_lang', normalized);
    } catch {
      // Ignore
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'en' ? 'ta' : 'en');
  }, [lang, setLang]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'ta' ? 'ta' : 'en';
    }
  }, [lang]);

  const t = useCallback(
    (key, fallback) => {
      const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
      return dict[key] || TRANSLATIONS.en[key] || fallback || key;
    },
    [lang]
  );

  return (
    <I18nContext.Provider value={{ lang, setLang, toggleLang, t, isTamil: lang === 'ta' }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      lang: 'en',
      setLang: () => {},
      toggleLang: () => {},
      t: (key, fallback) => TRANSLATIONS.en[key] || fallback || key,
      isTamil: false,
    };
  }
  return ctx;
}
