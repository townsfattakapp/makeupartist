// Baseline data, safe to run in any environment and safe to re-run.
// Inserts only what is missing: studio settings, service catalogue, portfolio categories,
// FAQs, message templates and the first owner account. Never invents reviews or statistics.
// Usage: npm run db:seed
import { connect } from './lib/env.mjs';
import { hashPassword } from './lib/password.mjs';

const db = await connect();
const log = (m) => console.log(`  ${m}`);

const PLACEHOLDER = {
  bridalRed: '/assets/587b54ee128220d06943bf8b1e10e629.jpg',
  bridalMehendi: '/assets/d3a107d3ee66dc6d617759fa20512c04.jpg',
  evening: '/assets/1f6bb0f30d7cb01cde4252abf97f888f.jpg',
  natural: '/assets/c54785dd41d0124d0ec1884c9c23b663.jpg',
  heritage: '/assets/08f19beeeda20fba94e79a06694b1d74.jpg',
  shringar: '/assets/ff293627f3f413d12a8f47c2a4f6a519.jpg',
};

try {
  await db.query('BEGIN');

  // --- Studio settings ------------------------------------------------------
  const settings = await db.query('SELECT id FROM site_settings LIMIT 1');
  if (!settings.rowCount) {
    await db.query(
      `INSERT INTO site_settings (studio_name, tagline, artist_name, bio, about_intro, contact_email, phone, whatsapp,
         instagram_handle, service_areas, response_time_hours, seo_title, seo_description, hero_image_url, city,
         public_whatsapp_message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        process.env.NEXT_PUBLIC_STUDIO_NAME || 'Kumkum Patel',
        'Bridal & occasion makeup artist',
        'Kumkum Patel',
        'Kumkum Patel is a bridal and occasion makeup artist. Her work is built on careful skin preparation, makeup that photographs true to the skin, and a calm, unhurried presence on the wedding morning.',
        'Every booking begins with a conversation about the outfit, the jewellery, the light and how you want to feel on the day.',
        'hello@kumkumpatel.com',
        '+91 98765 43210',
        process.env.NEXT_PUBLIC_WHATSAPP || '+919876543210',
        process.env.NEXT_PUBLIC_INSTAGRAM || 'kumkumpatelmakeup',
        ['Mumbai', 'Delhi NCR', 'Udaipur', 'Destination weddings on request'],
        24,
        'Kumkum Patel — Bridal & Occasion Makeup Artist',
        'Bridal, engagement, reception and occasion makeup by Kumkum Patel. Check your date and send a booking request online.',
        PLACEHOLDER.bridalRed,
        'Mumbai',
        'Hello! I would like to check availability for my event.',
      ],
    );
    log('studio settings created (review them in Admin → Settings)');
  }

  // --- Portfolio categories -------------------------------------------------
  const cats = await db.query('SELECT count(*)::int AS n FROM portfolio_categories');
  if (!cats.rows[0].n) {
    const list = [
      ['Bridal', 'bridal', 1],
      ['Engagement & reception', 'engagement-reception', 2],
      ['Haldi & mehendi', 'haldi-mehendi', 3],
      ['Party & occasion', 'party', 4],
      ['Editorial & shoots', 'editorial', 5],
    ];
    for (const [name, slug, order] of list) {
      await db.query('INSERT INTO portfolio_categories (name, slug, display_order) VALUES ($1,$2,$3)', [name, slug, order]);
    }
    log('portfolio categories created');
  }

  // --- Service catalogue ----------------------------------------------------
  const svc = await db.query('SELECT count(*)::int AS n FROM services');
  if (!svc.rows[0].n) {
    // Prices carried over from the previous site where one existed; everything else is
    // "on request" until the studio sets a price in Admin → Services.
    const services = [
      {
        title: 'Bridal Makeup', slug: 'bridal-makeup', category: 'Bridal', price: 45000, type: 'STARTING_AT', mins: 180, featured: true,
        short: 'Wedding-day makeup with a trial, skin preparation and the artist with you until the final look is set.',
        full: 'Bridal makeup is planned around your outfit, jewellery, venue light and the way you want to feel. It starts with a consultation and trial, and on the wedding morning includes skin preparation, makeup, lashes and dupatta setting, with time built in for photographs before you leave.',
        inc: ['Consultation and makeup trial', 'Skin preparation on the wedding morning', 'Makeup, lashes and dupatta setting', 'Touch-up essentials for the day'],
        prep: 'Please arrive with clean, moisturised skin. Avoid new facials or treatments in the week before the wedding.',
        img: PLACEHOLDER.bridalRed,
      },
      {
        title: 'Engagement Makeup', slug: 'engagement-makeup', category: 'Engagement', price: null, type: 'ON_REQUEST', mins: 120, featured: true,
        short: 'A polished look for the ring ceremony that suits both daylight photographs and evening lighting.',
        full: 'Engagement looks are softer than bridal but still built to last through a long function. We match the makeup to your outfit and the time of day, and finish with hairstyling coordination if needed.',
        inc: [], prep: '', img: PLACEHOLDER.natural,
      },
      {
        title: 'Reception Makeup', slug: 'reception-makeup', category: 'Reception', price: null, type: 'ON_REQUEST', mins: 120, featured: true,
        short: 'An evening look for the reception, designed for stage lighting and flash photography.',
        full: 'Reception makeup is usually more defined than the wedding look: richer eyes, a long-wearing lip and skin that stays fresh under warm stage lights.',
        inc: [], prep: '', img: PLACEHOLDER.evening,
      },
      {
        title: 'Haldi Makeup', slug: 'haldi-makeup', category: 'Haldi', price: null, type: 'ON_REQUEST', mins: 60,
        short: 'A fresh, light look that wears well through the haldi ceremony.',
        full: 'Haldi makeup stays light and water-resistant, focused on fresh skin, defined brows and lashes that will not run.',
        inc: [], prep: '', img: PLACEHOLDER.natural,
      },
      {
        title: 'Mehendi Makeup', slug: 'mehendi-makeup', category: 'Mehendi', price: null, type: 'ON_REQUEST', mins: 90,
        short: 'A colourful daytime look that complements a vibrant mehendi outfit.',
        full: 'Mehendi looks can play with colour. We plan the makeup around your outfit and the long hours you will be seated.',
        inc: [], prep: '', img: PLACEHOLDER.bridalMehendi,
      },
      {
        title: 'Party Makeup', slug: 'party-makeup', category: 'Party', price: 22000, type: 'STARTING_AT', mins: 90,
        short: 'Camera-ready makeup for cocktail evenings, sangeet nights and celebrations.',
        full: 'Defined contouring, long-wearing finishes and lashes tailored to your outfit, for events where you will be photographed all evening.',
        inc: ['Contouring and long-wear finish', 'Lashes suited to the look', 'Setting for flash photography'],
        prep: '', img: PLACEHOLDER.evening,
      },
      {
        title: 'HD Makeup', slug: 'hd-makeup', category: 'HD', price: null, type: 'ON_REQUEST', mins: 120,
        short: 'High-definition makeup with a skin-like finish for close-up photography and video.',
        full: 'HD makeup uses finely milled, buildable products for coverage that looks natural on high-resolution cameras.',
        inc: [], prep: '', img: PLACEHOLDER.heritage,
      },
      {
        title: 'Airbrush Makeup', slug: 'airbrush-makeup', category: 'Airbrush', price: null, type: 'ON_REQUEST', mins: 120,
        short: 'Lightweight, long-wearing airbrushed base for long days and warm venues.',
        full: 'An airbrushed base gives even, lightweight coverage that resists heat and humidity, finished by hand around the eyes and lips.',
        inc: [], prep: '', img: PLACEHOLDER.bridalMehendi,
      },
      {
        title: 'Pre-Wedding Shoot Makeup', slug: 'pre-wedding-makeup', category: 'Pre-Wedding', price: null, type: 'ON_REQUEST', mins: 120,
        short: 'Makeup for your pre-wedding shoot, with look changes planned around the shoot schedule.',
        full: 'We plan looks with your photographer so each outfit change has a matching makeup and hair adjustment, without slowing the shoot down.',
        inc: [], prep: '', img: PLACEHOLDER.natural,
      },
      {
        title: 'Photoshoot Makeup', slug: 'photoshoot-makeup', category: 'Photoshoot', price: 85000, type: 'STARTING_AT', mins: 480,
        short: 'Full-day makeup for editorial, campaign and commercial shoots, with on-set touch-ups.',
        full: 'For photographers, brands and agencies. Includes a look plan agreed in advance, makeup for each look and an artist on set for touch-ups through the day.',
        inc: ['Look plan agreed before the shoot', 'Makeup for each look', 'On-set touch-ups through the day'],
        prep: '', img: PLACEHOLDER.heritage,
      },
      {
        title: 'Family Makeup', slug: 'family-makeup', category: 'Family', price: 12000, type: 'STARTING_AT', mins: 60,
        short: 'Makeup for mothers, sisters and bridesmaids so the family looks cohesive in photographs.',
        full: 'Family and bridal party makeup, priced per person. Looks are coordinated with the bride’s so the photographs feel consistent.',
        inc: ['Skin preparation and tone correction', 'Lashes', 'Long-wearing finish'],
        prep: '', img: PLACEHOLDER.shringar,
      },
      {
        title: 'Personal Makeup Session', slug: 'personal-makeup-session', category: 'Personal Sessions', price: 25000, type: 'STARTING_AT', mins: 120,
        short: 'A one-to-one session to learn makeup for your own face, using your own kit.',
        full: 'We review the products you already own, then work through a day look and an evening look step by step so you can repeat them at home.',
        inc: ['Review of your current makeup kit', 'Day and evening look, step by step', 'Written product notes to take home'],
        prep: 'Bring the makeup and brushes you use most often.', img: PLACEHOLDER.natural,
      },
    ];
    let order = 1;
    for (const s of services) {
      await db.query(
        `INSERT INTO services (title, slug, category, short_description, full_description, price_from, price_type, price_indicative,
           duration_minutes, inclusions, preparation_guide, travel_policy, image_url, is_featured, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,$8,$9,$10,$11,$12,$13,$14)`,
        [s.title, s.slug, s.category, s.short, s.full, s.price, s.type, s.mins, s.inc, s.prep || null,
         'Travel within the city is included. Outstation and destination bookings include travel and stay, quoted separately.',
         s.img, !!s.featured, order++],
      );
    }
    log(`${services.length} services created (prices marked "on request" need setting)`);
  }

  // --- Portfolio ------------------------------------------------------------
  const looks = await db.query('SELECT count(*)::int AS n FROM portfolio_looks');
  if (!looks.rows[0].n) {
    const cat = Object.fromEntries((await db.query('SELECT slug, id FROM portfolio_categories')).rows.map((r) => [r.slug, r.id]));
    const list = [
      ['Red bridal with veil', 'red-bridal-with-veil', 'bridal', PLACEHOLDER.bridalRed, 'Classic red bridal look with a soft-focus veil, defined eyes and a warm rose lip.', true],
      ['Bridal with mehendi and gold', 'bridal-mehendi-gold', 'bridal', PLACEHOLDER.bridalMehendi, 'Traditional bridal styling with gold jewellery, a bindi and a coral lip.', true],
      ['Evening glam', 'evening-glam', 'party', PLACEHOLDER.evening, 'Sculpted cheekbones, a softly smoked eye and a deep wine lip.', true],
      ['Natural glow in ivory', 'natural-glow-ivory', 'engagement-reception', PLACEHOLDER.natural, 'Light, luminous skin with a red lip to complement an ivory and gold saree.', true],
      ['Heritage portrait', 'heritage-portrait', 'editorial', PLACEHOLDER.heritage, 'Editorial portrait styling with temple jewellery.', false],
      ['Shringar', 'shringar', 'bridal', PLACEHOLDER.shringar, 'Low-light bridal portrait with a maang tikka and soft glow.', false],
    ];
    let order = 1;
    for (const [title, slug, c, img, excerpt, featured] of list) {
      await db.query(
        `INSERT INTO portfolio_looks (title, slug, category_id, excerpt, description, client_type, finish_type, skin_tone_description,
           primary_image_url, gallery_urls, is_featured, status, display_order)
         VALUES ($1,$2,$3,$4,$4,'Bridal','Soft Glam','',$5,ARRAY[$5],$6,'PUBLISHED',$7)`,
        [title, slug, cat[c], excerpt, img, featured, order++],
      );
    }
    log('portfolio looks created with PLACEHOLDER images — replace them with the artist’s own work before launch');
  }

  // --- FAQs -----------------------------------------------------------------
  const faqs = await db.query('SELECT count(*)::int AS n FROM faqs');
  if (!faqs.rows[0].n) {
    const list = [
      ['Booking & Travel', 'How far in advance should I book?', 'Wedding dates during the main season fill early, so most brides book four to eight months ahead. Check your date on the booking page; if it shows as available, send a request and we will confirm within a day.'],
      ['Booking & Travel', 'When is my date confirmed?', 'Your date is held once the quotation is accepted and the advance payment is received. Until then a booking request does not reserve the date.'],
      ['Trials & Consultation', 'Do you offer a makeup trial?', 'Yes. Bridal bookings include a consultation, and a trial can be scheduled at the studio. The trial lets us agree on the look before the day.'],
      ['Booking & Travel', 'Do you travel for weddings?', 'Yes. Travel within the city is included. For outstation and destination weddings, travel and accommodation are added to the quotation.'],
      ['Products & Hygiene', 'What products do you use?', 'Professional, long-wearing products chosen for your skin type. Tell us about any allergies or sensitivities when you book and we will plan around them.'],
      ['Bridal', 'Can you do makeup for my family as well?', 'Yes. Family and bridal party makeup can be added to your booking. Let us know how many people when you send your request.'],
    ];
    let order = 1;
    for (const [category, q, a] of list) {
      await db.query('INSERT INTO faqs (category, question, answer, display_order) VALUES ($1,$2,$3,$4)', [category, q, a, order++]);
    }
    log('FAQs created');
  }

  // --- Message templates (WhatsApp) -------------------------------------------
  const templates = [
    ['lead_first_reply', 'First reply to a new enquiry', 'Hi {{customer_name}}, thank you for your enquiry for {{event_date}}. This is {{studio_name}}. Could you tell me a little more about your event and outfit? I will share availability and pricing right after.'],
    ['quotation', 'Quotation', 'Hi {{customer_name}}, as discussed, the quotation for {{service}} on {{event_date}} is {{amount}}. An advance of {{advance_amount}} confirms the date. The price holds until {{valid_until}}. Reference: {{reference}}.\n\nSee the full quotation: {{quotation_link}}'],
    ['booking_confirmed', 'Booking confirmation', 'Hi {{customer_name}}, your booking {{reference}} for {{event_date}} at {{event_time}} is confirmed. Location: {{location}}. Thank you for choosing {{studio_name}}!'],
    ['payment_reminder', 'Payment reminder', 'Hi {{customer_name}}, a gentle reminder that {{balance}} is pending for booking {{reference}} ({{event_date}}). Please let me know once it is done. Thank you!'],
    ['appointment_reminder', 'Appointment reminder', 'Hi {{customer_name}}, looking forward to seeing you on {{event_date}} at {{event_time}} ({{location}}). Please arrive with clean, moisturised skin.'],
    ['consultation_reminder', 'Consultation reminder', 'Hi {{customer_name}}, this is a reminder of our consultation on {{task_date}}. See you then!'],
    ['follow_up', 'Follow-up', 'Hi {{customer_name}}, just checking in about your event on {{event_date}}. Would you like me to hold the date for you?'],
    ['payment_receipt', 'Payment received', 'Hi {{customer_name}}, thank you! We have received {{amount}} for booking {{reference}}. Receipt number {{receipt_number}}.'],
    // Automatic client messages (Settings → WhatsApp automations). Each detail must exist on the record, or the message waits in Ready to send.
    ['lead_received', 'Booking request received', 'Hi {{customer_name}}, thank you for your booking request ({{reference}}) for {{event_date}}. This is {{studio_name}}. We have received it and will reply shortly with availability and a quotation. Your date is reserved only once the quotation is accepted and the advance is paid.'],
    ['charge_added', 'Extra charge added', 'Hi {{customer_name}}, a charge of {{charge_amount}} for {{charge_description}} has been added to booking {{reference}} ({{event_date}}). The balance due is now {{balance}}. Please reply here if you have any questions. {{studio_name}}'],
    ['booking_rescheduled', 'Booking date changed', 'Hi {{customer_name}}, your booking {{reference}} has been moved from {{previous_date}} to {{event_date}} at {{event_time}}. Location: {{location}}. Please reply here if anything looks wrong. {{studio_name}}'],
    ['booking_cancelled', 'Booking cancelled', 'Hi {{customer_name}}, your booking {{reference}} for {{event_date}} has been cancelled. Cancellation charge: {{cancellation_charge}}. Refund due to you: {{refund_amount}}. Thank you, {{studio_name}}.'],
    ['advance_reminder', 'Advance reminder', 'Hi {{customer_name}}, we are holding {{event_date}} for you. An advance of {{advance_amount}} confirms the booking ({{reference}}). Please let us know once it is paid, or if you have any questions. {{studio_name}}'],
    ['thank_you', 'Thank you', 'Hi {{customer_name}}, thank you for choosing {{studio_name}}! It was lovely working with you. If you have a moment, we would love to hear how everything went.'],
    ['academy_application_received', 'Academy application received', 'Hi {{customer_name}}, thank you for applying to the {{studio_name}} academy ({{reference}}). We have received your interest in {{course}} and will be in touch shortly about batches, timings and fees. Applying does not reserve a seat yet.'],
  ];
  for (const [key, name, body] of templates) {
    await db.query(
      `INSERT INTO message_templates (key, name, channel, body) VALUES ($1,$2,'WHATSAPP',$3) ON CONFLICT (key) DO NOTHING`,
      [key, name, body],
    );
  }

  // --- First owner account + team profile -------------------------------------
  const owners = await db.query(`SELECT count(*)::int AS n FROM users WHERE role = 'OWNER' AND is_active AND NOT must_reset_password`);
  if (!owners.rows[0].n) {
    const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
    const password = process.env.SEED_OWNER_PASSWORD;
    if (email && password) {
      const name = process.env.SEED_OWNER_NAME || 'Studio owner';
      const member = await db.query(
        `INSERT INTO team_members (name, role_title, pay_type, color, email) VALUES ($1, 'LEAD_ARTIST', 'NONE', '#7A4E3A', $2) RETURNING id`,
        [name, email],
      );
      await db.query(
        `INSERT INTO users (email, password_hash, name, role, team_member_id, must_reset_password) VALUES ($1,$2,$3,'OWNER',$4,false)
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'OWNER', is_active = true,
           must_reset_password = false, team_member_id = EXCLUDED.team_member_id`,
        [email, hashPassword(password), name, member.rows[0].id],
      );
      log(`owner account ${email} created`);
    } else {
      log('no owner account yet — run: npm run user:create -- --email you@example.com --name "Your Name" --role OWNER');
    }
  }

  await db.query('COMMIT');
  console.log('✓ Seed complete.');
} catch (err) {
  await db.query('ROLLBACK');
  console.error('Seed failed:', err.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
