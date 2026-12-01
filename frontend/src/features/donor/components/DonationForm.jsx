import { useId } from 'react';
import Input from '@/components/ui/Input.jsx';
import Select from '@/components/ui/Select.jsx';
import Button from '@/components/ui/Button.jsx';
import Card from '@/components/ui/Card.jsx';
import LocationPicker from '@/components/shared/LocationPicker.jsx';
import { FOOD_TYPES, FOOD_CATEGORIES, FOOD_UNITS, DONATION_LIMITS } from '@/constants/index.js';
import { formatDateTime, formatTime, toOptions } from '@/utils/format.js';
import { SAFETY_CHECKS } from '../donor.constants.js';
import { emptyItem } from '../utils/donationForm.js';
import { localInputToMs } from '../utils/datetime.js';

// Donation form shared by the Post and Edit pages. The parent owns the state and the errors.
// errors: { "items.0.name": "message", "pickupWindow.end": "...", ... } using the server's
// field paths, so client checks and server errors appear under the same input.

const FOOD_TYPE_OPTIONS = toOptions(FOOD_TYPES);
const CATEGORY_OPTIONS = toOptions(FOOD_CATEGORIES);
const UNIT_OPTIONS = toOptions(FOOD_UNITS);

/** Plain-language summary of the chosen times, e.g. "NGOs can pick up between 7:00 pm and 9:00 pm". */
const timeHelp = (f) => {
  const start = localInputToMs(f.pickupStart);
  const end = localInputToMs(f.pickupEnd);
  const best = localInputToMs(f.bestBefore);
  if ([start, end, best].some(Number.isNaN) || start >= end) return null;
  const sameDay = new Date(start).toDateString() === new Date(end).toDateString();
  return `NGOs can pick up between ${formatDateTime(start)} and ${sameDay ? formatTime(end) : formatDateTime(end)}. The food must be eaten by ${formatDateTime(best)}.`;
};

function Section({ title, subtitle, children }) {
  return (
    <Card title={title} subtitle={subtitle}>
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

export default function DonationForm({
  form,
  setForm,
  errors = {},
  showSafety = true,
  onSubmit,
  submitLabel,
  saving = false,
  secondaryAction = null,
}) {
  const safetyId = useId();
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setItem = (index, key) => (e) =>
    setForm((f) => ({
      ...f,
      items: f.items.map((it, i) => (i === index ? { ...it, [key]: e.target.value } : it)),
    }));
  const addItem = () => setForm((f) => ({ ...f, items: [...f.items, emptyItem()] }));
  const removeItem = (index) => setForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== index) }));
  const toggleCheck = (key) =>
    setForm((f) => ({ ...f, safetyChecklist: { ...f.safetyChecklist, [key]: !f.safetyChecklist[key] } }));

  const submit = (e) => {
    e.preventDefault();
    onSubmit();
  };

  const help = timeHelp(form);
  const locationError = errors['location.lat'] || errors['location.lng'] || errors.location;

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <Section title="1. What food is it?" subtitle="List each dish with its quantity.">
        <ul className="space-y-3">
          {form.items.map((item, i) => (
            <li key={i} className="grid grid-cols-12 gap-2 rounded-md border border-gray-100 p-2 sm:border-0 sm:p-0">
              <Input
                className="col-span-12 sm:col-span-6"
                label={`Item ${i + 1} name`}
                placeholder="e.g. Veg biryani"
                maxLength={100}
                value={item.name}
                onChange={setItem(i, 'name')}
                error={errors[`items.${i}.name`]}
                required
              />
              <Input
                className="col-span-5 sm:col-span-2"
                label="Quantity"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={item.quantity}
                onChange={setItem(i, 'quantity')}
                error={errors[`items.${i}.quantity`]}
                required
              />
              <Select
                className="col-span-4 sm:col-span-2"
                label="Unit"
                options={UNIT_OPTIONS}
                value={item.unit}
                onChange={setItem(i, 'unit')}
                error={errors[`items.${i}.unit`]}
              />
              <div className="col-span-3 flex items-end sm:col-span-2">
                <Button
                  variant="secondary"
                  className="w-full px-2"
                  onClick={() => removeItem(i)}
                  disabled={form.items.length <= 1}
                  aria-label={`Remove item ${i + 1}`}
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {errors.items && <p className="text-xs text-red-600">{errors.items}</p>}
        <Button variant="secondary" onClick={addItem} disabled={form.items.length >= DONATION_LIMITS.MAX_ITEMS}>
          + Add another item
        </Button>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Input
            label="Servings"
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            hint="How many people it feeds"
            value={form.totalServings}
            onChange={set('totalServings')}
            error={errors.totalServings}
            required
          />
          <Input
            label="Weight (kg)"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            hint="A rough estimate is fine"
            value={form.estimatedWeightKg}
            onChange={set('estimatedWeightKg')}
            error={errors.estimatedWeightKg}
            required
          />
          <Select
            label="Veg / non-veg"
            options={FOOD_TYPE_OPTIONS}
            value={form.foodType}
            onChange={set('foodType')}
            error={errors.foodType}
          />
          <Select
            label="Category"
            options={CATEGORY_OPTIONS}
            value={form.category}
            onChange={set('category')}
            error={errors.category}
          />
        </div>
      </Section>

      <Section title="2. When?" subtitle="Times are in your local time.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Prepared at"
            type="datetime-local"
            hint="When the food was cooked or packed"
            value={form.preparedAt}
            onChange={set('preparedAt')}
            error={errors.preparedAt}
            required
          />
          <Input
            label="Best before"
            type="datetime-local"
            hint={`More than ${DONATION_LIMITS.MIN_MINUTES_BEFORE_EXPIRY} min from now, within ${DONATION_LIMITS.MAX_SHELF_LIFE_HOURS} h of preparation`}
            value={form.bestBefore}
            onChange={set('bestBefore')}
            error={errors.bestBefore}
            required
          />
          <Input
            label="Pickup from"
            type="datetime-local"
            value={form.pickupStart}
            onChange={set('pickupStart')}
            error={errors['pickupWindow.start']}
            required
          />
          <Input
            label="Pickup until"
            type="datetime-local"
            hint="Must end by the best-before time"
            value={form.pickupEnd}
            onChange={set('pickupEnd')}
            error={errors['pickupWindow.end']}
            required
          />
        </div>
        {help && (
          <p className="rounded-md bg-brand-light px-3 py-2 text-sm text-brand-dark" aria-live="polite">
            {help}
          </p>
        )}
      </Section>

      <Section title="3. Where?" subtitle="NGOs near this point are alerted. Your full address is shared only with the NGO that claims it.">
        <LocationPicker
          label="Pickup location"
          hint="Tap the map or drag the pin. You can also use your current location or type the numbers."
          value={{ lat: form.lat, lng: form.lng }}
          onChange={({ lat, lng }) => setForm((f) => ({ ...f, lat, lng }))}
          error={locationError}
          required
        />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Input
            className="col-span-2 sm:col-span-4"
            label="Street address"
            maxLength={200}
            autoComplete="street-address"
            value={form.line1}
            onChange={set('line1')}
            error={errors['address.line1']}
            required
          />
          <Input label="City" maxLength={60} autoComplete="address-level2" value={form.city} onChange={set('city')} error={errors['address.city']} required />
          <Input label="State" maxLength={60} autoComplete="address-level1" value={form.state} onChange={set('state')} error={errors['address.state']} required />
          <Input
            label="Pincode"
            inputMode="numeric"
            maxLength={6}
            autoComplete="postal-code"
            value={form.pincode}
            onChange={set('pincode')}
            error={errors['address.pincode']}
            required
          />
          <Input
            label="Contact phone"
            type="tel"
            inputMode="tel"
            maxLength={16}
            hint="Optional: for the NGO volunteer"
            value={form.contactPhone}
            onChange={set('contactPhone')}
            error={errors.contactPhone}
          />
        </div>
      </Section>

      {showSafety && (
        <Section title="4. Food safety" subtitle="All four must be true before food can be shared.">
          <fieldset aria-describedby={safetyId}>
            <legend className="sr-only">Safety checklist</legend>
            <p id={safetyId} className="sr-only">
              All four confirmations are required.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {SAFETY_CHECKS.map(([key, title, explanation]) => {
                const error = errors[`safetyChecklist.${key}`];
                return (
                  <label
                    key={key}
                    className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 ${
                      error ? 'border-red-400' : 'border-gray-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
                      checked={Boolean(form.safetyChecklist[key])}
                      onChange={() => toggleCheck(key)}
                      aria-invalid={Boolean(error)}
                    />
                    <span>
                      <span className="block text-sm font-medium text-gray-900">{title}</span>
                      <span className="block text-xs text-gray-600">{explanation}</span>
                      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        </Section>
      )}

      <Section title={showSafety ? '5. Anything else?' : '4. Anything else?'} subtitle="Optional">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Allergens"
            placeholder="e.g. contains nuts, dairy"
            maxLength={300}
            value={form.allergenInfo}
            onChange={set('allergenInfo')}
            error={errors.allergenInfo}
          />
          <Input
            label="Notes for the NGO"
            placeholder="e.g. ring the bell at the back gate"
            maxLength={500}
            value={form.notes}
            onChange={set('notes')}
            error={errors.notes}
          />
        </div>
        <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-md border border-gray-200 p-3">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0 accent-brand"
            checked={Boolean(form.autoApprovePartial)}
            onChange={() => setForm((f) => ({ ...f, autoApprovePartial: !f.autoApprovePartial }))}
          />
          <span>
            <span className="block text-sm font-medium text-gray-900">Let NGOs take part of this food without asking me</span>
            <span className="block text-xs text-gray-600">
              An NGO can ask for only some of the items (for example 2 of 10 pizzas). Tick this to approve such requests
              automatically; otherwise you approve or reject each one.
            </span>
          </span>
        </label>
      </Section>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {secondaryAction}
        <Button type="submit" loading={saving} className="sm:min-w-40">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
