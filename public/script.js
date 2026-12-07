import { createAppointment } from './model.js';

const CLINIC_HOURS = {
  // 0 = Sun, 1 = Mon ... 6 = Sat; times in "HH:MM" (24-hour)
  0: { open: '08:00', close: '21:00' },
  1: { open: '08:00', close: '21:00' },
  2: { open: '08:00', close: '21:00' },
  3: { open: '08:00', close: '21:00' },
  4: { open: '08:00', close: '21:00' },
  5: { open: '08:00', close: '21:00' },
  6: { open: '08:00', close: '21:00' }
};

function parseMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function isClinicOpenNow(now = new Date()) {
  const schedule = CLINIC_HOURS[now.getDay()];
  if (!schedule || !schedule.open || !schedule.close) return false;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  return currentMinutes >= parseMinutes(schedule.open) && currentMinutes < parseMinutes(schedule.close);
}

function updateClinicStatusBadge() {
  const badge = document.getElementById('clinicStatusBadge');
  const label = document.getElementById('clinicStatusLabel');
  if (!badge || !label) return;

  const open = isClinicOpenNow();
  badge.classList.toggle('is-open', open);
  badge.classList.toggle('is-closed', !open);
  label.textContent = open ? 'Open' : 'Closed';
}

const TEAM_DATA = {
  staff: [
    {
      name: 'Dr. E. Varun Kumar',
      degree: 'M.D.S',
      specialization: 'Oral & Maxillofacial Surgery',
      image: 'Varun.jpeg'
    },
    {
      name: 'Dr. K. Rahul',
      degree: 'M.D.S',
      specialization: 'Conservative Dentistry & Endodontics',
      image: 'Rahul.jpeg'
    },
    {
      name: 'Dr. S. Praveen Kumar',
      degree: 'M.D.S',
      specialization: 'Periodontology & Implantology',
      image: 'Praveen.jpeg'
    }
  ]
};

const SERVICES_DATA = [
  {
    title: 'Teeth Cleaning & Scaling',
    category: 'GENERAL & PREVENTIVE',
    image: 'Teeth_Cleaning.MP4',
    desc: 'Removal of plaque, tartar and stains to maintain healthy teeth and gums.'
  },
  {
    title: 'Braces & Orthodontics',
    category: 'COSMETIC & ORTHODONTICS',
    image: '6529143-uhd_4096_2160_25fps.MP4',
    desc: 'Correction of misaligned teeth and bite problems.'
  },
  {
    title: 'Root Canal Treatment',
    category: 'RESTORATIVE & ROOT CANAL',
    image: 'root_canal.MP4',
    desc: 'Treatment for infected or damaged tooth pulp to preserve natural teeth.'
  },
  {
    title: 'Teeth Whitening',
    category: 'COSMETIC & ORTHODONTICS',
    image: 'teeth_whitening.MP4',
    desc: 'Cosmetic treatment to improve tooth brightness and smile appearance.'
  },
  {
    title: 'Crowns & Bridges',
    category: 'RESTORATIVE & ROOT CANAL',
    image: 'dental_crown.MP4',
    desc: 'Restoration of damaged or missing teeth.'
  },
  {
    title: 'Dental Implants',
    category: 'RESTORATIVE & ROOT CANAL',
    image: 'jonathan-borba-W9YEY6G8LVM-unsplash.JPG',
    desc: 'Replacement of missing teeth using dental implants.'
  }
];

const CONFIDENCE_ACCORDIONS = [
  {
    id: 'conf-1',
    title: 'A Great Smile Matters In More Ways Than One - Just Ask Your Visakhapatnam Dentist!',
    content: 'Beyond aesthetics, healthy teeth and gums play a vital role in digestion, speech clarity, and overall systemic health. Regular preventive visits help detect small concerns early before they become complex or painful.'
  },
  {
    id: 'conf-2',
    title: 'Wave Dental Care Has Appointments Available Now at Dutt Island, | Siripuram Junction Visakhapatnam',
    content: 'Conveniently located at Dutt Island, | Siripuram Junction Visakhapatnam, we reserve daily openings for new patients, routine check-ups, and same-day emergency dental relief.'
  },
  {
    id: 'conf-3',
    title: 'Convenient Appointment Times To Suit You - Come & Meet Your Dentist in Visakhapatnam',
    content: 'We understand school runs, work schedules, and commuting demands. With flexible weekday appointments, Saturday availability, and instant online booking, caring for your smile fits effortlessly into your week.'
  },
  {
    id: 'conf-4',
    title: 'Experienced & Caring Dental Specialists in Visakhapatnam',
    content: 'Led by our experienced clinical team, we combine years of comprehensive experience with gentle, transparent communication at every step of your care.'
  },
  {
    id: 'conf-5',
    title: "Wave Dental Care's Biggest Investment Is In The Caring Staff",
    content: 'From the moment you step into our reception lounge, our warm support team and dental assistants ensure anxious patients, seniors, and children feel calm, heard, and genuinely cared for.'
  }
];

const TESTIMONIALS_DATA = [
  {
    name: 'Surya N N',
    treatment: 'Dental Implant & Fillings',
    quote: 'Felt confident right away with Dr. Prabhakar; the neat clinic and courteous team brought great relief from sensitivity.'
  },
  {
    name: 'Arjun Gara',
    treatment: 'Pediatric & Family Care',
    quote: 'Dr. Prabhakar cared for our family with patience and minimal pain, giving us complete peace of mind.'
  },
  {
    name: 'Srinu Polireddi',
    treatment: 'Dental Implant',
    quote: 'Smooth missing-tooth implant replacement with Dr. Prabhakar and quality care right here in Visakhapatnam.'
  },
  {
    name: 'Landa Akanksha',
    treatment: 'Emergency Dental Care',
    quote: 'Prompt, calm, and compassionate emergency care during a critical night—truly grateful for the support.'
  }
];

let currentTeamCategory = 'staff';
let currentServiceFilter = 'ALL';
let currentServiceOffset = 0;
const openAccordionMap = {};
let bookingSubmitTimer = null;

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isVideoMedia(src) {
  return /\.(mp4|webm|ogg)(\?.*)?$/i.test(String(src || ''));
}

function syncBodyModalLock() {
  const bookingOpen = document.getElementById('bookingModalBackdrop').classList.contains('show');
  const detailOpen = document.getElementById('detailModalBackdrop').classList.contains('show');
  document.body.style.overflow = bookingOpen || detailOpen ? 'hidden' : '';
}

// Sticky Header Scroll Behavior
function updateHeaderOnScroll() {
  const header = document.getElementById('mainHeader');
  const mobileBtn = document.getElementById('mobileMenuBtn');
  const scrolled = window.scrollY > 50;

  if (scrolled) {
    header.classList.remove('transparent-top');
    header.classList.add('scrolled-light');
    if (mobileBtn) mobileBtn.style.backgroundColor = 'rgba(124, 102, 158, 0.1)';
  } else {
    header.classList.add('transparent-top');
    header.classList.remove('scrolled-light');
    if (mobileBtn) mobileBtn.style.backgroundColor = 'rgba(255, 255, 255, 0.18)';
  }
}

// Mobile Drawer Toggle
function toggleMobileMenu() {
  const drawer = document.getElementById('mobileMenuDrawer');
  const icon = document.getElementById('mobileMenuIcon');
  const isHidden = drawer.classList.contains('d-none');

  if (isHidden) {
    drawer.classList.remove('d-none');
    icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />';
  } else {
    drawer.classList.add('d-none');
    icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16" />';
  }
}

function closeMobileMenu() {
  const drawer = document.getElementById('mobileMenuDrawer');
  const icon = document.getElementById('mobileMenuIcon');
  drawer.classList.add('d-none');
  icon.innerHTML = '<path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16" />';
}

// Services Filter & Single-Row Cards with Arrow Navigation
function getFilteredServices() {
  return currentServiceFilter === 'ALL'
    ? SERVICES_DATA
    : SERVICES_DATA.filter((item) => item.category === currentServiceFilter);
}

function renderServicesCarousel() {
  const grid = document.getElementById('servicesCarouselGrid');
  const filtered = getFilteredServices();
  if (!filtered.length) {
    grid.innerHTML = '';
    return;
  }

  const ordered = [];
  for (let i = 0; i < filtered.length; i++) {
    ordered.push(filtered[(currentServiceOffset + i) % filtered.length]);
  }

  grid.innerHTML = ordered
    .map((service) => {
      const encodedTitle = encodeURIComponent(service.title);
      const safeTitle = escapeHtml(service.title);
      const safeMedia = escapeHtml(service.image);
      const fallbackImg = `https://placehold.co/600x375/EAE6F2/342647?text=${encodedTitle}`;

      const mediaHtml = isVideoMedia(service.image)
        ? `<video
             src="${safeMedia}"
             autoplay
             muted
             loop
             playsinline
             preload="metadata"
             class="w-100 h-100 object-fit-cover"
           ></video>`
        : `<img
             src="${safeMedia}"
             onerror="this.src='${fallbackImg}'"
             alt="${safeTitle}"
           />`;

      return `
        <div class="treatment-slide-item">
          <div class="treatment-info-card" onclick="openServiceDetailByTitle('${safeTitle}')" style="cursor: pointer;">
            <div class="treatment-card-img-wrap">
              ${mediaHtml}
            </div>
            <div class="p-4 d-flex flex-column flex-grow-1">
              <h3 class="fs-5 fw-semibold text-charcoal mb-2">
                ${safeTitle}
              </h3>
              <p class="small text-bodygray mb-0" style="line-height: 1.65;">
                ${escapeHtml(service.desc)}
              </p>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function selectServiceFilter(category) {
  currentServiceFilter = category;
  currentServiceOffset = 0;

  const tabs = document.querySelectorAll('#serviceFilterTabs [data-service-filter]');
  tabs.forEach((btn) => {
    if (btn.getAttribute('data-service-filter') === category) {
      btn.className = 'btn btn-lavender btn-lavender-sm px-4 py-2';
    } else {
      btn.className = 'btn btn-pill-outline';
    }
  });

  renderServicesCarousel();
}

function scrollServices(direction) {
  const filtered = getFilteredServices();
  if (filtered.length <= 1) return;
  currentServiceOffset = (currentServiceOffset + direction + filtered.length) % filtered.length;
  renderServicesCarousel();
}

// Team Render & Tabs
function renderTeamMembers() {
  const grid = document.getElementById('teamMembersGrid');
  const list = TEAM_DATA[currentTeamCategory] || TEAM_DATA.staff;

  grid.innerHTML = list
    .map((person) => {
      const encodedName = encodeURIComponent(person.name);
      const degree = person.degree || 'M.D.S';
      const specialization = person.specialization || '';

      return `
        <div class="col-12 col-sm-6 col-md-4 d-flex flex-column align-items-center align-items-sm-start">
          <div class="circle-avatar-team mb-3">
            <img
              src="${escapeHtml(person.image)}"
              onerror="this.src='https://placehold.co/400x400/EAE6F2/342647?text=${encodedName}'"
              alt="${escapeHtml(person.name)}"
              style="object-position: top;"
            />
          </div>
          <h3 class="fs-5 fw-semibold text-charcoal ps-sm-2 mb-1 text-lg-nowrap">
            ${escapeHtml(person.name)}, <span class="small fw-semibold text-lavender">${escapeHtml(degree)}</span>
          </h3>
          ${
            specialization
              ? `<p class="ps-sm-2 small text-bodygray mb-0">${escapeHtml(specialization)}</p>`
              : ''
          }
        </div>
      `;
    })
    .join('');
}

function selectTeamCategory() {
  currentTeamCategory = 'staff';
  const btnStaff = document.getElementById('tabBtnStaff');
  if (btnStaff) {
    btnStaff.className = 'btn btn-lavender btn-lavender-sm px-4 py-2';
  }
  renderTeamMembers();
}

// Accordions (Confidence Section)
function renderAccordions() {
  const confContainer = document.getElementById('confidenceAccordionList');
  confContainer.innerHTML = CONFIDENCE_ACCORDIONS.map((item) => {
    const isOpen = Boolean(openAccordionMap[item.id]);
    return `
      <div class="wave-accordion-card">
        <button
          type="button"
          onclick="toggleAccordionItem('${item.id}')"
          aria-expanded="${isOpen}"
          class="btn w-100 px-3 px-sm-4 py-3 d-flex align-items-center gap-3 text-start border-0 bg-transparent"
        >
          <svg
            id="chevron-${item.id}"
            class="chevron-rotate text-lavender flex-shrink-0 ${isOpen ? 'rotated' : ''}"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            stroke-width="2.4"
            viewBox="0 0 24 24"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
          </svg>
          <span class="fw-medium text-charcoal" style="font-size: 1.02rem; line-height: 1.4;">
            ${escapeHtml(item.title)}
          </span>
        </button>
        <div id="collapse-${item.id}" class="accordion-collapse-smooth px-5 text-bodygray small ${isOpen ? 'is-open' : ''}">
          <div class="pb-3 ps-2" style="line-height: 1.65;">
            ${escapeHtml(item.content)}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function toggleAccordionItem(id) {
  openAccordionMap[id] = !openAccordionMap[id];
  const isOpen = openAccordionMap[id];
  const collapseEl = document.getElementById(`collapse-${id}`);
  const chevronEl = document.getElementById(`chevron-${id}`);
  if (collapseEl) collapseEl.classList.toggle('is-open', isOpen);
  if (chevronEl) chevronEl.classList.toggle('rotated', isOpen);
}

// Testimonials Render
function renderTestimonials() {
  const grid = document.getElementById('testimonialsGrid');
  if (!grid) return;

  grid.innerHTML = TESTIMONIALS_DATA.map((item) => `
    <div class="col-12 col-md-6 col-lg-3">
      <div class="testimonial-card p-4 p-sm-4 d-flex flex-column justify-content-between">
        <div>
          <div class="d-flex align-items-center justify-content-between mb-2">
            <span class="testimonial-quote-mark">&ldquo;</span>
            <span class="testimonial-stars" aria-label="5 out of 5 stars">&#9733;&#9733;&#9733;&#9733;&#9733;</span>
          </div>
          <p class="text-bodygray small mb-4" style="line-height: 1.7;">
            ${escapeHtml(item.quote)}
          </p>
        </div>
        <div class="pt-3 border-top" style="border-color: rgba(124, 102, 158, 0.16) !important;">
          <h3 class="fs-6 fw-semibold text-charcoal mb-0">${escapeHtml(item.name)}</h3>
          <span class="small text-lavender fw-medium">${escapeHtml(item.treatment)}</span>
        </div>
      </div>
    </div>
  `).join('');
}

// Phone Validation & Booking Modal Helpers
function setBookingModalView(viewName) {
  document.getElementById('bookingFormView').classList.toggle('d-none', viewName !== 'form');
  document.getElementById('bookingLoadingView').classList.toggle('d-none', viewName !== 'loading');
  document.getElementById('bookingErrorView').classList.toggle('d-none', viewName !== 'error');
  document.getElementById('bookingSuccessView').classList.toggle('d-none', viewName !== 'success');
}

function returnToBookingForm() {
  setBookingModalView('form');
}

function validateTenDigitPhone(input) {
  const digitsOnly = input.value.replace(/\D/g, '').slice(0, 10);
  if (input.value !== digitsOnly) {
    input.value = digitsOnly;
  }

  const errorEl = document.getElementById('bookingPhoneError');
  const isValid = digitsOnly.length === 10;

  if (!isValid) {
    input.classList.add('is-invalid');
    errorEl.classList.remove('d-none');
  } else {
    input.classList.remove('is-invalid');
    errorEl.classList.add('d-none');
  }

  return isValid;
}

function getTomorrowDateString() {
  const tomorrow = new Date(Date.now() + 86400000);
  return tomorrow.toISOString().split('T')[0];
}

function openBookingModal(preselectService = '', preselectDentist = '') {
  if (bookingSubmitTimer) {
    clearTimeout(bookingSubmitTimer);
    bookingSubmitTimer = null;
  }

  const serviceSelect = document.getElementById('bookingService');
  const dentistSelect = document.getElementById('bookingDentist');
  const dateInput = document.getElementById('bookingDate');
  const nameInput = document.getElementById('bookingName');
  const phoneInput = document.getElementById('bookingPhone');
  const phoneError = document.getElementById('bookingPhoneError');
  const notesInput = document.getElementById('bookingNotes');
  const confirmBtn = document.getElementById('confirmBookingBtn');

  if (preselectService) {
    const matchedOpt = Array.from(serviceSelect.options).find((opt) =>
      opt.text.toLowerCase().includes(preselectService.toLowerCase())
    );
    serviceSelect.value = matchedOpt ? matchedOpt.text : 'Teeth Cleaning & Scaling';
  } else {
    serviceSelect.value = 'Teeth Cleaning & Scaling';
  }

  dentistSelect.value = preselectDentist || 'First Available Dentist';
  dateInput.value = getTomorrowDateString();

  if (nameInput) {
    nameInput.value = '';
    nameInput.classList.remove('is-invalid');
  }
  if (phoneInput) {
    phoneInput.value = '';
    phoneInput.classList.remove('is-invalid');
  }
  if (dateInput) {
    dateInput.classList.remove('is-invalid');
  }
  if (phoneError) {
    phoneError.classList.add('d-none');
  }
  if (notesInput) {
    notesInput.value = '';
  }
  if (confirmBtn) {
    confirmBtn.disabled = false;
  }

  setBookingModalView('form');
  document.getElementById('bookingModalBackdrop').classList.add('show');
  syncBodyModalLock();
}

function closeBookingModal() {
  if (bookingSubmitTimer) {
    clearTimeout(bookingSubmitTimer);
    bookingSubmitTimer = null;
  }
  const confirmBtn = document.getElementById('confirmBookingBtn');
  if (confirmBtn) confirmBtn.disabled = false;
  document.getElementById('bookingModalBackdrop').classList.remove('show');
  syncBodyModalLock();
}

async function handleBookingSubmit(event) {
  event.preventDefault();
  if (bookingSubmitTimer) return;

  const nameInput = document.getElementById('bookingName');
  const phoneInput = document.getElementById('bookingPhone');
  const dateInput = document.getElementById('bookingDate');
  const confirmBtn = document.getElementById('confirmBookingBtn');

  const name = nameInput.value.trim();
  const phone = phoneInput.value.trim();
  const date = dateInput.value;
  const service = document.getElementById('bookingService').value;
  const dentist = document.getElementById('bookingDentist').value;
  const time = document.getElementById('bookingTime').value;
  const notes = document.getElementById('bookingNotes').value.trim();

  if (!name) {
    nameInput.classList.add('is-invalid');
    document.getElementById('bookingErrorMessage').textContent = 'Please enter your full name before confirming.';
    setBookingModalView('error');
    return;
  }
  nameInput.classList.remove('is-invalid');

  if (!validateTenDigitPhone(phoneInput)) {
    document.getElementById('bookingErrorMessage').textContent = 'number must be 10 digits';
    setBookingModalView('error');
    return;
  }

  if (!date) {
    dateInput.classList.add('is-invalid');
    document.getElementById('bookingErrorMessage').textContent = 'Please select a preferred appointment date.';
    setBookingModalView('error');
    return;
  }
  dateInput.classList.remove('is-invalid');

  if (confirmBtn) confirmBtn.disabled = true;
  setBookingModalView('loading');

  const payload = {
    patientName: name,
    patientPhone: phone,
    service,
    doctor: dentist,
    date,
    time,
    notes: notes || 'Online landing page booking',
    name,
    phone,
    dentist
  };

  try {
    const result = await createAppointment(payload);

    if (!result || result.success === false || result.offline) {
      document.getElementById('bookingErrorMessage').textContent =
        result?.message || 'Booking could not be completed. Please check your connection and try again.';
      setBookingModalView('error');
      return;
    }

    const notesRow = notes
      ? `<div class="pt-2 mt-2 border-top" style="border-color: rgba(124, 102, 158, 0.18) !important;">
           <span class="text-secondary small d-block mb-1">Notes</span>
           <span class="text-charcoal small fst-italic">"${escapeHtml(notes)}"</span>
         </div>`
      : '';

    const waStatusText =
      result.whatsappSent === false
        ? `<div class="pt-2 mt-2 border-top small text-lavender-deep" style="border-color: rgba(124, 102, 158, 0.18) !important;">
             WhatsApp status: Pending manual confirmation (${escapeHtml(result.whatsappError || 'check template/recipient')})
           </div>`
        : `<div class="pt-2 mt-2 border-top small text-lavender fw-medium" style="border-color: rgba(124, 102, 158, 0.18) !important;">
             WhatsApp confirmation sent to +91 ${escapeHtml(phone)}
           </div>`;

    const summaryEl = document.getElementById('bookingConfirmationSummary');
    summaryEl.innerHTML = `
      <div class="row g-2 small">
        <div class="col-6">
          <span class="text-secondary d-block">Patient</span>
          <strong class="text-charcoal">${escapeHtml(name)}</strong>
        </div>
        <div class="col-6">
          <span class="text-secondary d-block">Phone</span>
          <strong class="text-charcoal">${escapeHtml(phone)}</strong>
        </div>
        <div class="col-6 pt-1">
          <span class="text-secondary d-block">Service</span>
          <strong class="text-charcoal">${escapeHtml(service)}</strong>
        </div>
        <div class="col-6 pt-1">
          <span class="text-secondary d-block">Dentist</span>
          <strong class="text-charcoal">${escapeHtml(dentist)}</strong>
        </div>
        <div class="col-6 pt-1">
          <span class="text-secondary d-block">Date</span>
          <strong class="text-charcoal">${escapeHtml(date)}</strong>
        </div>
        <div class="col-6 pt-1">
          <span class="text-secondary d-block">Time</span>
          <strong class="text-charcoal">${escapeHtml(time)}</strong>
        </div>
      </div>
      ${notesRow}
      ${waStatusText}
    `;

    setBookingModalView('success');
  } catch (err) {
    console.error('Booking request failed:', err);
    document.getElementById('bookingErrorMessage').textContent =
      err?.message || 'Network error while submitting your booking. Please try again.';
    setBookingModalView('error');
  } finally {
    if (confirmBtn) confirmBtn.disabled = false;
  }
}

// Detail Modal Helpers (Team Bio & Service Info)
function openDetailModal({ role, title, body, image, ctaLabel, onCtaClick }) {
  const avatarWrap = document.getElementById('detailModalAvatarWrap');
  const imgEl = document.getElementById('detailModalImage');
  const videoEl = document.getElementById('detailModalVideo');

  if (image) {
    avatarWrap.classList.remove('d-none');
    if (isVideoMedia(image)) {
      imgEl.classList.add('d-none');
      imgEl.removeAttribute('src');
      videoEl.classList.remove('d-none');
      videoEl.src = image;
      videoEl.play().catch(() => {});
    } else {
      videoEl.classList.add('d-none');
      videoEl.pause();
      videoEl.removeAttribute('src');
      imgEl.classList.remove('d-none');
      imgEl.src = image;
      imgEl.alt = title;
    }
  } else {
    avatarWrap.classList.add('d-none');
    if (videoEl) {
      videoEl.pause();
      videoEl.removeAttribute('src');
    }
  }

  document.getElementById('detailModalRole').textContent = role;
  document.getElementById('detailModalTitle').textContent = title;
  document.getElementById('detailModalBody').textContent = body;

  const ctaBtn = document.getElementById('detailModalCtaBtn');
  ctaBtn.textContent = ctaLabel;
  ctaBtn.onclick = onCtaClick;

  document.getElementById('detailModalBackdrop').classList.add('show');
  syncBodyModalLock();
}

function closeDetailModal() {
  const videoEl = document.getElementById('detailModalVideo');
  if (videoEl) {
    videoEl.pause();
    videoEl.removeAttribute('src');
  }
  document.getElementById('detailModalBackdrop').classList.remove('show');
  syncBodyModalLock();
}

function openTeamBioByIndex(category, index) {
  const list = TEAM_DATA[category] || TEAM_DATA.staff;
  const person = list[index];
  if (!person) return;

  openDetailModal({
    role: person.role,
    title: person.name,
    body: person.bio,
    image: person.image,
    ctaLabel: `BOOK WITH ${person.name.toUpperCase()}`,
    onCtaClick: () => {
      closeDetailModal();
      openBookingModal('', 'First Available Dentist');
    }
  });
}

function openServiceDetailByTitle(title) {
  const service = SERVICES_DATA.find((s) => s.title === title);
  if (!service) return;

  openDetailModal({
    role: 'Wave Dental Care',
    title: service.title,
    body: service.desc,
    image: service.image,
    ctaLabel: 'BOOK APPOINTMENT',
    onCtaClick: () => {
      closeDetailModal();
      openBookingModal(service.title);
    }
  });
}

Object.assign(window, {
  openBookingModal,
  closeBookingModal,
  returnToBookingForm,
  validateTenDigitPhone,
  handleBookingSubmit,
  toggleMobileMenu,
  closeMobileMenu,
  selectTeamCategory,
  selectServiceFilter,
  scrollServices,
  toggleAccordionItem,
  openTeamBioByIndex,
  openServiceDetailByTitle,
  closeDetailModal
});

// Initialize Page on Load
window.addEventListener('DOMContentLoaded', () => {
  updateClinicStatusBadge();
  renderServicesCarousel();
  renderTeamMembers();
  renderAccordions();
  renderTestimonials();
  updateHeaderOnScroll();
  setInterval(updateClinicStatusBadge, 60000);
});

window.addEventListener('scroll', updateHeaderOnScroll, { passive: true });