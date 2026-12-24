import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiClient } from "../apiClient.js";
import SectionHeading from "../components/SectionHeading.jsx";

function messageFrom(error, fallback) {
  return error.response?.data?.message ?? fallback;
}

function formatPrice(amount) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(amount / 100);
}

function formatDate(value, timezone = "Europe/London") {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date(value));
}

function readableStatus(value = "") {
  return value.replaceAll("_", " ");
}

function todayInLondon() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function BookingCard({ booking }) {
  return (
    <article className="booking-card">
      <div className="booking-card-heading">
        <div>
          <p className="eyebrow">{booking.service?.name ?? "Home service"}</p>
          <h2>{formatDate(booking.startAt, booking.timezone)}</h2>
        </div>
        <span className={`booking-status status-${booking.status}`}>{readableStatus(booking.status)}</span>
      </div>
      <p className="muted">{booking.durationMinutes} minutes · {booking.timezone}</p>
      <div className="booking-card-footer">
        <strong>{formatPrice(booking.totalPence)}</strong>
        <Link className="text-link" to={`/bookings/${booking._id}`}>View details →</Link>
      </div>
    </article>
  );
}

export function BookingFlowPage() {
  const { estimateId } = useParams();
  const navigate = useNavigate();
  const [estimate, setEstimate] = useState(null);
  const [profile, setProfile] = useState(null);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [address, setAddress] = useState({
    label: "Home",
    addressLine1: "",
    addressLine2: "",
    town: "",
    postcode: "",
  });
  const [addressSearch, setAddressSearch] = useState("");
  const [addressSuggestions, setAddressSuggestions] = useState([]);
  const [addressSearchError, setAddressSearchError] = useState("");
  const [addressSearchUnavailable, setAddressSearchUnavailable] = useState(false);
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [selectedStartAt, setSelectedStartAt] = useState("");
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let active = true;
    Promise.all([
      apiClient.get(`/bookings/estimates/${estimateId}`),
      apiClient.get("/customers/me"),
    ])
      .then(([estimateResponse, profileResponse]) => {
        if (!active) return;
        const nextEstimate = estimateResponse.data.data;
        const customer = profileResponse.data.data;
        setEstimate(nextEstimate);
        setProfile(customer);
        setAddress((current) => ({ ...current, postcode: nextEstimate.postcode }));
        const defaultAddress = customer.addresses.find((item) => item.isDefault);
        if (defaultAddress && defaultAddress.postcode === nextEstimate.postcode) {
          setSelectedAddressId(defaultAddress._id);
          setAddressSearch(`${defaultAddress.addressLine1}, ${defaultAddress.town}`);
          setAddress({
            label: defaultAddress.label,
            addressLine1: defaultAddress.addressLine1,
            addressLine2: defaultAddress.addressLine2 ?? "",
            town: defaultAddress.town,
            postcode: defaultAddress.postcode,
          });
        }
      })
      .catch((requestError) => {
        if (active) setError(messageFrom(requestError, "Could not load your booking estimate."));
      });
    return () => { active = false; };
  }, [estimateId]);

  useEffect(() => {
    if (addressSearch.trim().length < 4) {
      setAddressSuggestions([]);
      setAddressSearchError("");
      setAddressSearchUnavailable(false);
      return undefined;
    }
    if (addressSearchUnavailable) return undefined;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setAddressSearchError("");
      apiClient.get("/location/autocomplete", {
        params: { q: addressSearch },
        signal: controller.signal,
      })
        .then(({ data }) => setAddressSuggestions(data.data.suggestions))
        .catch((requestError) => {
          if (!controller.signal.aborted) {
            if (requestError.response?.data?.message === "Address lookup is not configured") {
              setAddressSearchUnavailable(true);
              setAddressSearchError("Address search is not set up yet. Enter your full address in the fields below.");
            } else {
              setAddressSearchError(messageFrom(requestError, "Address suggestions are unavailable."));
            }
            setAddressSuggestions([]);
          }
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addressSearch, addressSearchUnavailable]);

  const selectAddressSuggestion = async (placeId) => {
    setAddressSearchError("");
    try {
      const { data } = await apiClient.get(`/location/places/${encodeURIComponent(placeId)}`);
      const selected = data.data;
      setAddressSearch(selected.formattedAddress);
      setAddressSuggestions([]);
      setSelectedAddressId("");
      setAddress((current) => ({
        ...current,
        addressLine1: selected.addressLine1,
        addressLine2: selected.addressLine2,
        town: selected.town,
        postcode: selected.postcode,
      }));
    } catch (requestError) {
      setAddressSearchError(messageFrom(requestError, "Could not load this address."));
    }
  };

  useEffect(() => {
    if (!estimate || !date) {
      setSlots([]);
      setSelectedStartAt("");
      return undefined;
    }
    const controller = new AbortController();
    setError("");
    setLoadingSlots(true);
    setSelectedStartAt("");
    apiClient
      .get("/bookings/availability", {
        params: { estimateId, date },
        signal: controller.signal,
      })
      .then(({ data }) => setSlots(data.data.items))
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setError(messageFrom(requestError, "Could not load available times."));
          setSlots([]);
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingSlots(false); });
    return () => controller.abort();
  }, [date, estimate, estimateId]);

  const savedAddresses = useMemo(
    () => profile?.addresses?.filter((item) => item.postcode === estimate?.postcode) ?? [],
    [estimate?.postcode, profile?.addresses],
  );

  const updateAddress = (key, value) => {
    setSelectedAddressId("");
    setAddress((current) => ({ ...current, [key]: value }));
  };

  const submitDispute = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const { data } = await apiClient.post(`/disputes/bookings/${bookingId}`, {
        complaint: disputeComplaint,
        evidence: disputeEvidence.split("\n").map((item) => item.trim()).filter(Boolean),
      });
      setDispute(data.data.dispute);
      setDisputeComplaint("");
      setDisputeEvidence("");
      setNotice("Your dispute has been submitted for review.");
      await loadBooking();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not submit the dispute."));
    }
  };

  const respondToDispute = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const { data } = await apiClient.post(`/disputes/bookings/${bookingId}/response`, {
        response: disputeResponse,
        evidence: disputeResponseEvidence.split("\n").map((item) => item.trim()).filter(Boolean),
      });
      setDispute(data.data.dispute);
      setDisputeResponse("");
      setDisputeResponseEvidence("");
      setNotice("Your response has been added to the dispute.");
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not submit the dispute response."));
    }
  };

  const selectSavedAddress = (id) => {
    setSelectedAddressId(id);
    const selected = savedAddresses.find((item) => item._id === id);
    if (selected) {
      setAddress({
        label: selected.label,
        addressLine1: selected.addressLine1,
        addressLine2: selected.addressLine2 ?? "",
        town: selected.town,
        postcode: selected.postcode,
      });
    } else {
      setAddress((current) => ({ ...current, addressLine1: "", addressLine2: "", town: "" }));
    }
  };

  const submitBooking = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      const { data } = await apiClient.post(
        "/bookings",
        {
          estimateId,
          startAt: selectedStartAt,
          address: {
            ...address,
            ...(selectedAddressId ? { savedAddressId: selectedAddressId } : {}),
          },
        },
        { headers: { "Idempotency-Key": idempotencyKey } },
      );
      const booking = data.data.booking;
      if (booking.paymentStatus === "awaiting_payment") {
        const checkout = await apiClient.post(
          `/payments/customer/bookings/${booking._id}/checkout`,
          {},
          { headers: { "Idempotency-Key": crypto.randomUUID() } },
        );
        window.location.assign(checkout.data.data.url);
        return;
      }
      navigate(`/bookings/${booking._id}`, { replace: true });
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not create this booking. Please review your details and retry."));
    } finally {
      setSubmitting(false);
    }
  };

  if (error && !estimate) {
    return <section className="section"><p className="form-message form-error" role="alert">{error}</p><Link className="text-link" to="/">Explore services</Link></section>;
  }
  if (!estimate) return <section className="section"><p className="muted">Loading your booking details…</p></section>;

  return (
    <section className="section booking-page">
      <Link className="text-link back-link" to={`/services/${estimate.service.slug}`}>← Back to service</Link>
      <SectionHeading eyebrow="SECURE YOUR TIME" title="Complete your booking" action={<span className="catalog-count">Step 1 of 1</span>} />
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      <form className="booking-layout" onSubmit={submitBooking}>
        <div className="booking-main">
          <section className="booking-section">
            <p className="eyebrow">01 · SERVICE ADDRESS</p>
            <h2>Where should we come?</h2>
            <p className="muted">The address postcode must match your availability check: {estimate.postcode}.</p>
            <label className="auth-field">
              <span>Find your address (optional)</span>
              <input value={addressSearch} autoComplete="off" onChange={(event) => setAddressSearch(event.target.value)} placeholder="Start typing your UK address" />
            </label>
            {addressSearchError && <p className={`form-message ${addressSearchUnavailable ? "form-info" : "form-error"}`} role={addressSearchUnavailable ? "status" : "alert"}>{addressSearchError}</p>}
            {addressSuggestions.length > 0 && <div className="address-suggestions" role="listbox" aria-label="Address suggestions">
              {addressSuggestions.map((item) => <button type="button" role="option" key={item.placeId} onClick={() => void selectAddressSuggestion(item.placeId)}>{item.description}</button>)}
            </div>}
            {savedAddresses.length > 0 && (
              <label className="auth-field">
                <span>Use a saved address</span>
                <select value={selectedAddressId} onChange={(event) => selectSavedAddress(event.target.value)}>
                  <option value="">Enter a different address</option>
                  {savedAddresses.map((item) => <option value={item._id} key={item._id}>{item.label} · {item.addressLine1}</option>)}
                </select>
              </label>
            )}
            <div className="booking-address-grid">
              <label className="auth-field"><span>Address label</span><input value={address.label} maxLength="40" onChange={(event) => updateAddress("label", event.target.value)} required /></label>
              <label className="auth-field"><span>Address line 1</span><input value={address.addressLine1} autoComplete="address-line1" onChange={(event) => updateAddress("addressLine1", event.target.value)} required /></label>
              <label className="auth-field"><span>Address line 2 (optional)</span><input value={address.addressLine2} autoComplete="address-line2" onChange={(event) => updateAddress("addressLine2", event.target.value)} /></label>
              <label className="auth-field"><span>Town or city</span><input value={address.town} autoComplete="address-level2" onChange={(event) => updateAddress("town", event.target.value)} required /></label>
              <label className="auth-field"><span>UK postcode</span><input value={address.postcode} autoComplete="postal-code" onChange={(event) => updateAddress("postcode", event.target.value.toUpperCase())} required /></label>
            </div>
          </section>

          <section className="booking-section">
            <p className="eyebrow">02 · DATE AND TIME</p>
            <h2>Choose an available time</h2>
            <p className="muted">Times are shown in UK local time (Europe/London); GMT and BST changes are handled automatically.</p>
            <label className="auth-field booking-date-field"><span>Booking date</span><input type="date" value={date} min={todayInLondon()} onChange={(event) => setDate(event.target.value)} required /></label>
            {loadingSlots && <p className="muted">Checking provider schedules…</p>}
            {!loadingSlots && date && slots.length === 0 && <p className="form-message">No compatible provider times are available for this date. Try another date.</p>}
            {slots.length > 0 && (
              <div className="booking-slot-grid" role="radiogroup" aria-label="Available booking times">
                {slots.map((slot) => (
                  <label className={`booking-slot ${selectedStartAt === slot.startAt ? "is-selected" : ""}`} key={slot.startAt}>
                    <input type="radio" name="booking-slot" value={slot.startAt} checked={selectedStartAt === slot.startAt} onChange={() => setSelectedStartAt(slot.startAt)} />
                    <span>{slot.label}</span>
                  </label>
                ))}
              </div>
            )}
          </section>
        </div>
        <aside className="booking-summary">
          <p className="eyebrow">BOOKING SUMMARY</p>
          <h2>{estimate.service.name}</h2>
          <p className="muted">{estimate.durationMinutes} minutes · {estimate.postcode}</p>
          <div className="booking-summary-items">
            {estimate.breakdown.breakdown.items.map((item, index) => (
              <div className="breakdown-row" key={`${item.type}-${index}`}>
                <span>{item.name ?? item.type.replaceAll("_", " ")}</span>
                <span>{formatPrice(item.amount)}</span>
              </div>
            ))}
            {estimate.breakdown.fees.map((fee) => <div className="breakdown-row" key={fee.name}><span>{fee.name}</span><span>{formatPrice(fee.amount)}</span></div>)}
            <div className="breakdown-row"><span>Tax</span><span>{formatPrice(estimate.breakdown.tax)}</span></div>
            <div className="breakdown-row breakdown-total"><span>Total</span><span>{formatPrice(estimate.totalPence)}</span></div>
          </div>
          <p className="estimate-note">Price and rule version {estimate.pricingRuleVersion} were calculated by the server.</p>
          <p className="booking-payment-note">Your payment is processed securely by Stripe. The provider is paid only after the job is completed and the configured release period passes.</p>
          <button className="button button-primary auth-submit" type="submit" disabled={!selectedStartAt || !address.addressLine1 || !address.town || submitting}>
            {submitting ? "Preparing secure checkout…" : "Continue to secure payment"}
          </button>
        </aside>
      </form>
    </section>
  );
}

export function MyBookingsPage() {
  const [group, setGroup] = useState("upcoming");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiClient
      .get("/bookings", { params: { group, page } })
      .then(({ data }) => {
        if (active) {
          setItems(data.data.items);
          setPagination(data.data.pagination);
        }
      })
      .catch((requestError) => { if (active) setError(messageFrom(requestError, "Could not load your bookings.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [group, page]);

  const changeGroup = (value) => {
    setGroup(value);
    setPage(1);
  };

  return (
    <section className="section booking-page">
      <SectionHeading eyebrow="YOUR HOMIX ACCOUNT" title="My bookings" action={<Link className="button button-primary" to="/">Explore services</Link>} />
      <div className="booking-tabs" role="tablist" aria-label="Booking history">
        {["upcoming", "past", "all"].map((item) => <button key={item} type="button" className={group === item ? "active" : ""} onClick={() => changeGroup(item)}>{item[0].toUpperCase() + item.slice(1)}</button>)}
      </div>
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {loading && <p className="muted">Loading bookings…</p>}
      {!loading && !error && items.length === 0 && <div className="catalog-empty"><span className="placeholder-icon">◷</span><h2>No {group === "all" ? "" : `${group} `}bookings yet</h2><p>Your home service appointments will appear here.</p><Link className="button button-primary mt-6" to="/">Explore services</Link></div>}
      <div className="booking-card-list">{items.map((booking) => <BookingCard booking={booking} key={booking._id} />)}</div>
      {pagination?.pages > 1 && <div className="booking-pagination"><button className="button button-secondary" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><span>Page {page} of {pagination.pages}</span><button className="button button-secondary" type="button" disabled={page >= pagination.pages} onClick={() => setPage((current) => current + 1)}>Next</button></div>}
    </section>
  );
}

export function BookingDetailPage() {
  const { bookingId } = useParams();
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState([]);
  const [selectedStartAt, setSelectedStartAt] = useState("");
  const [supportSubject, setSupportSubject] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [dispute, setDispute] = useState(null);
  const [disputeComplaint, setDisputeComplaint] = useState("");
  const [disputeEvidence, setDisputeEvidence] = useState("");
  const [disputeResponse, setDisputeResponse] = useState("");
  const [disputeResponseEvidence, setDisputeResponseEvidence] = useState("");
  const [notice, setNotice] = useState("");
  const [photos, setPhotos] = useState({ before: [], after: [] });
  const [providerRating, setProviderRating] = useState("5");
  const [serviceRating, setServiceRating] = useState("5");
  const [reviewFeedback, setReviewFeedback] = useState("");
  const [providerIsFavorite, setProviderIsFavorite] = useState(false);
  const [favoriteProviderSaving, setFavoriteProviderSaving] = useState(false);

  const loadBooking = async () => {
    const [bookingResponse, disputeResponse] = await Promise.all([
      apiClient.get(`/bookings/${bookingId}`),
      apiClient.get(`/disputes/bookings/${bookingId}`),
    ]);
    setDetail(bookingResponse.data.data);
    setDispute(disputeResponse.data.data.dispute);
  };

  const continueToPayment = async () => {
    setError("");
    try {
      const { data } = await apiClient.post(
        `/payments/customer/bookings/${bookingId}/checkout`,
        {},
        { headers: { "Idempotency-Key": crypto.randomUUID() } },
      );
      window.location.assign(data.data.url);
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not start secure checkout."));
    }
  };

  const refreshPaymentStatus = async () => {
    setError("");
    try {
      await apiClient.get(`/payments/customer/bookings/${bookingId}`);
      await loadBooking();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not refresh payment status."));
    }
  };
  useEffect(() => {
    let active = true;
    Promise.all([
      apiClient.get(`/bookings/${bookingId}`),
      apiClient.get(`/disputes/bookings/${bookingId}`),
    ])
      .then(([bookingResponse, disputeResponse]) => {
        if (!active) return;
        setDetail(bookingResponse.data.data);
        setDispute(disputeResponse.data.data.dispute);
      })
      .catch((requestError) => { if (active) setError(messageFrom(requestError, "Could not load this booking.")); });
    return () => { active = false; };
  }, [bookingId]);

  useEffect(() => {
    const providerId = detail?.booking?.provider?._id;
    if (detail?.booking?.status !== "completed" || !providerId) return undefined;
    let active = true;
    apiClient.get("/customers/me/favorites")
      .then(({ data }) => {
        if (active) setProviderIsFavorite(data.data.providers.some((item) => item._id === providerId));
      })
      .catch((requestError) => {
        if (active) setError(messageFrom(requestError, "Could not load saved providers."));
      });
    return () => { active = false; };
  }, [detail?.booking?.provider?._id, detail?.booking?.status]);

  useEffect(() => {
    if (!detail || action !== "reschedule" || !date) {
      setSlots([]);
      setSelectedStartAt("");
      return undefined;
    }
    const controller = new AbortController();
    apiClient
      .get(`/bookings/${bookingId}/availability`, { params: { date }, signal: controller.signal })
      .then(({ data }) => setSlots(data.data.items))
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(messageFrom(requestError, "Could not check new times."));
      });
    return () => controller.abort();
  }, [action, bookingId, date, detail]);

  const sendCancellation = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const { data } = await apiClient.post(`/bookings/${bookingId}/cancellation`, { reason });
      setNotice(`Request received. Refund status: ${readableStatus(data.data.cancellation.refundEligibility)}. Refund eligibility follows the configured policy and is not a legal determination.`);
      setAction("");
      setReason("");
      await loadBooking();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not submit the cancellation request."));
    }
  };

  const sendReschedule = async (event) => {
    event.preventDefault();
    setError("");
    try {
      await apiClient.post(`/bookings/${bookingId}/reschedule`, { reason, startAt: selectedStartAt });
      setNotice("Reschedule request sent for review.");
      setAction("");
      setReason("");
      await loadBooking();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not submit the reschedule request."));
    }
  };

  const sendSupport = async (event) => {
    event.preventDefault();
    setError("");
    try {
      await apiClient.post(`/bookings/${bookingId}/support`, { subject: supportSubject, message: supportMessage });
      setNotice("Your support request has been sent to the Homix team.");
      setAction("");
      setSupportSubject("");
      setSupportMessage("");
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not contact support."));
    }
  };

  const reviewExtension = async (extensionId, decision) => {
    setError("");
    try {
      await apiClient.patch(`/bookings/${bookingId}/extensions/${extensionId}`, { decision });
      setNotice(decision === "approved" ? "Additional work approved. The booking total has been updated." : "Additional work declined. No extra charge was added.");
      await loadBooking();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not review the additional work request."));
    }
  };

  const reviewCompletion = async () => {
    setError("");
    try {
      await apiClient.post(`/bookings/${bookingId}/completion`, { decision: "approve" });
      setNotice("Job marked complete. Thank you.");
      await loadBooking();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not review job completion."));
    }
  };

  const submitReview = async (event) => {
    event.preventDefault();
    setError("");
    try {
      await apiClient.post(`/reviews/bookings/${bookingId}`, {
        providerRating: Number(providerRating),
        serviceRating: Number(serviceRating),
        feedback: reviewFeedback,
      });
      setNotice("Thank you. Your verified review has been submitted for moderation.");
      await loadBooking();
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not submit your review."));
    }
  };

  const toggleFavoriteProvider = async () => {
    const providerId = booking.provider?._id;
    if (!providerId) return;
    setFavoriteProviderSaving(true);
    setError("");
    try {
      const method = providerIsFavorite ? "delete" : "put";
      await apiClient[method](`/customers/me/favorites/providers/${providerId}`);
      setProviderIsFavorite(!providerIsFavorite);
    } catch (requestError) {
      setError(messageFrom(requestError, "Could not update saved providers."));
    } finally {
      setFavoriteProviderSaving(false);
    }
  };

  const loadPhotos = async (kind) => {
    setError("");
    try {
      const { data } = await apiClient.get(`/bookings/${bookingId}/photos/${kind}`);
      setPhotos((current) => ({ ...current, [kind]: data.data.urls }));
    } catch (requestError) {
      setError(messageFrom(requestError, `Could not load ${kind}-work photos.`));
    }
  };

  if (error && !detail) return <section className="section"><p className="form-message form-error" role="alert">{error}</p><Link className="text-link" to="/bookings">Back to bookings</Link></section>;
  if (!detail) return <section className="section"><p className="muted">Loading booking…</p></section>;

  const { booking, address, estimate, statusHistory, cancellationRequests, extensionRequests = [] } = detail;
  const canManage = !["cancelled", "expired", "completed", "disputed"].includes(booking.status);
  const requestOpen = cancellationRequests.some((request) => request.status === "requested");

  return (
    <section className="section booking-page">
      <Link className="text-link back-link" to="/bookings">← My bookings</Link>
      <SectionHeading eyebrow="BOOKING DETAILS" title={booking.service?.name ?? estimate.serviceName} action={<span className={`booking-status status-${booking.status}`}>{readableStatus(booking.status)}</span>} />
      {error && <p className="form-message form-error" role="alert">{error}</p>}
      {notice && <p className="form-message form-success" role="status">{notice}</p>}
      <div className="booking-detail-grid">
        <div className="booking-main">
          <section className="booking-section">
            <h2>{formatDate(booking.startAt, booking.timezone)}</h2>
            <p className="muted">{booking.durationMinutes} minutes · UK local time ({booking.timezone})</p>
            <p>{address.addressLine1}{address.addressLine2 ? `, ${address.addressLine2}` : ""}, {address.town}, {address.postcode}</p>
            <a className="text-link" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${address.addressLine1}, ${address.town}, ${address.postcode}`)}`}>Open directions in Google Maps</a>
            <p className="booking-payment-note">
              {booking.status === "pending_payment"
                ? "Complete secure checkout to confirm this booking. Provider payouts are released after completion and the configured delay."
                : `Payment status: ${readableStatus(booking.paymentStatus)}.`}
            </p>
            {booking.paymentStatus === "awaiting_payment" && (
              <div className="booking-action-buttons">
                <button className="button button-primary" type="button" onClick={continueToPayment}>Continue to secure payment</button>
                <button className="button button-secondary" type="button" onClick={refreshPaymentStatus}>Refresh payment status</button>
              </div>
            )}
          </section>
          <section className="booking-section">
            <h2>Price breakdown</h2>
            <div className="booking-summary-items">
              {estimate.breakdown.breakdown.items.map((item, index) => <div className="breakdown-row" key={`${item.type}-${index}`}><span>{item.name ?? item.type.replaceAll("_", " ")}</span><span>{formatPrice(item.amount)}</span></div>)}
              {estimate.breakdown.fees.map((fee) => <div className="breakdown-row" key={fee.name}><span>{fee.name}</span><span>{formatPrice(fee.amount)}</span></div>)}
              <div className="breakdown-row"><span>Tax</span><span>{formatPrice(estimate.breakdown.tax)}</span></div>
              <div className="breakdown-row breakdown-total"><span>Total</span><span>{formatPrice(booking.totalPence)}</span></div>
            </div>
            <p className="estimate-note">Pricing rule version {estimate.pricingRuleVersion} · GBP</p>
            <p className="muted">Payment receipts depend on the Stripe account’s customer email settings.</p>
          </section>
          <section className="booking-section">
            <h2>Booking timeline</h2>
            <ol className="booking-timeline">
              {statusHistory.map((item, index) => <li key={`${item._id ?? index}-${item.occurredAt}`}><strong>{readableStatus(item.toStatus)}</strong><span>{formatDate(item.occurredAt)}</span>{item.reason && <small>{item.reason}</small>}</li>)}
            </ol>
          </section>
          {booking.status === "completed" && (
            <section className="booking-section">
              <h2>Review your service</h2>
              {detail.review ? (
                <article className="booking-extension-card">
                  <strong>Verified booking · {readableStatus(detail.review.status)}</strong>
                  <p>Provider rating: {detail.review.providerRating}/5 · Service rating: {detail.review.serviceRating}/5</p>
                  {detail.review.feedback && <p>{detail.review.feedback}</p>}
                </article>
              ) : (
                <form className="auth-form" onSubmit={submitReview}>
                  <label className="auth-field"><span>Provider rating</span><select value={providerRating} onChange={(event) => setProviderRating(event.target.value)}>{[5, 4, 3, 2, 1].map((rating) => <option value={rating} key={rating}>{rating} out of 5</option>)}</select></label>
                  <label className="auth-field"><span>Service rating</span><select value={serviceRating} onChange={(event) => setServiceRating(event.target.value)}>{[5, 4, 3, 2, 1].map((rating) => <option value={rating} key={rating}>{rating} out of 5</option>)}</select></label>
                  <label className="auth-field"><span>Written feedback (optional)</span><textarea rows="4" maxLength="3000" value={reviewFeedback} onChange={(event) => setReviewFeedback(event.target.value)} /></label>
                  <button className="button button-primary" type="submit">Submit verified review</button>
                </form>
              )}
            </section>
          )}
          {extensionRequests.length > 0 && <section className="booking-section">
            <h2>Additional work</h2>
            <div className="booking-extension-list">
              {extensionRequests.map((extension) => <article className="booking-extension-card" key={extension._id}>
                <strong>{formatPrice(extension.amountPence)} · {extension.requestedMinutes} extra minutes</strong>
                <p>{extension.reason}</p>
                <p className="muted">Status: {readableStatus(extension.status)}</p>
                {extension.status === "requested" && booking.status === "in_progress" && <div className="booking-action-buttons">
                  <button className="button button-primary" type="button" onClick={() => reviewExtension(extension._id, "approved")}>Approve additional work</button>
                  <button className="button button-secondary" type="button" onClick={() => reviewExtension(extension._id, "rejected")}>Decline</button>
                </div>}
              </article>)}
            </div>
          </section>}
          {["provider_assigned", "provider_on_the_way", "arrived", "in_progress", "awaiting_customer_approval", "completed"].includes(booking.status) && <section className="booking-section">
            <h2>Work photos</h2>
            <div className="booking-action-buttons">
              <button className="button button-secondary" type="button" onClick={() => loadPhotos("before")}>View before-work photos</button>
              <button className="button button-secondary" type="button" onClick={() => loadPhotos("after")}>View after-work photos</button>
            </div>
            {["before", "after"].map((kind) => photos[kind].length > 0 && <div className="booking-photo-links" key={kind}>
              <strong>{kind === "before" ? "Before work" : "After work"}</strong>
              {photos[kind].map((url, index) => <a href={url} target="_blank" rel="noreferrer" key={url}>Photo {index + 1}</a>)}
            </div>)}
          </section>}
        </div>
        <aside className="booking-summary">
          <p className="eyebrow">BOOKING ACTIONS</p>
          {canManage && !requestOpen && (
            <div className="booking-action-buttons">
              <button className="button button-primary" type="button" onClick={() => setAction(action === "reschedule" ? "" : "reschedule")}>Request a new time</button>
              <button className="button button-secondary" type="button" onClick={() => setAction(action === "cancellation" ? "" : "cancellation")}>Request cancellation</button>
            </div>
          )}
          {requestOpen && <p className="muted">A booking request is awaiting review.</p>}
          {!dispute && !["cancelled", "expired"].includes(booking.status) && <div className="booking-support">
            <h3>Raise a booking dispute</h3>
            <button type="button" className="text-button" onClick={() => setAction(action === "dispute" ? "" : "dispute")}>Submit a complaint</button>
            {action === "dispute" && <form className="auth-form" onSubmit={submitDispute}>
              <label className="auth-field"><span>What happened?</span><textarea rows="4" minLength="10" maxLength="5000" required value={disputeComplaint} onChange={(event) => setDisputeComplaint(event.target.value)} /></label>
              <label className="auth-field"><span>Evidence notes (one item per line)</span><textarea rows="3" maxLength="5000" value={disputeEvidence} onChange={(event) => setDisputeEvidence(event.target.value)} /></label>
              <button className="button button-primary" type="submit">Send dispute for review</button>
            </form>}
          </div>}
          {booking.status === "awaiting_customer_approval" && <div className="booking-completion-actions">
            <h3>Review completed work</h3>
            <p className="muted">Approve the job or submit a dispute if there is an issue.</p>
            <div className="booking-action-buttons">
              <button className="button button-primary" type="button" onClick={reviewCompletion}>Approve completion</button>
            </div>
          </div>}
          {booking.status === "completed" && booking.service?.slug && <Link className="button button-secondary" to={`/services/${booking.service.slug}`}>Book this service again</Link>}
          {booking.status === "completed" && booking.provider?._id && <button className="button button-secondary" type="button" disabled={favoriteProviderSaving} onClick={() => void toggleFavoriteProvider()}>{favoriteProviderSaving ? "Saving…" : providerIsFavorite ? "Remove saved provider" : "Save this provider"}</button>}
          {dispute && <section className="booking-section">
            <h2>Dispute · {readableStatus(dispute.status)}</h2>
            <p><strong>{dispute.initiatorRole === "customer" ? "Your complaint" : "Provider complaint"}:</strong> {dispute.complaint}</p>
            {dispute.providerResponse && <p><strong>Provider response:</strong> {dispute.providerResponse}</p>}
            {dispute.customerResponse && <p><strong>Your response:</strong> {dispute.customerResponse}</p>}
            {dispute.status !== "resolved" && dispute.initiatorRole === "provider" && <form className="auth-form" onSubmit={respondToDispute}>
              <label className="auth-field"><span>Your response</span><textarea rows="4" minLength="10" maxLength="5000" required value={disputeResponse} onChange={(event) => setDisputeResponse(event.target.value)} /></label>
              <label className="auth-field"><span>Evidence notes (one item per line)</span><textarea rows="3" maxLength="5000" value={disputeResponseEvidence} onChange={(event) => setDisputeResponseEvidence(event.target.value)} /></label>
              <button className="button button-primary" type="submit">Submit response</button>
            </form>}
            {dispute.status === "resolved" && <p className="estimate-note">Admin outcome: {dispute.decision?.replaceAll("_", " ")}. Recorded adjustment: {formatPrice(dispute.adjustmentPence ?? 0)}; this is not a payment or refund.</p>}
          </section>}
          {action === "cancellation" && <form className="auth-form" onSubmit={sendCancellation}><label className="auth-field"><span>Reason for cancellation</span><textarea value={reason} minLength="3" maxLength="1000" onChange={(event) => setReason(event.target.value)} required /></label><button className="button button-primary auth-submit">Submit request</button></form>}
          {action === "reschedule" && <form className="auth-form" onSubmit={sendReschedule}><label className="auth-field"><span>New date</span><input type="date" value={date} min={todayInLondon()} onChange={(event) => setDate(event.target.value)} required /></label>{slots.length > 0 && <label className="auth-field"><span>Available time</span><select value={selectedStartAt} onChange={(event) => setSelectedStartAt(event.target.value)} required><option value="">Choose a time</option>{slots.map((slot) => <option value={slot.startAt} key={slot.startAt}>{slot.label}</option>)}</select></label>}{date && slots.length === 0 && <p className="muted">No compatible times are available on this date.</p>}<label className="auth-field"><span>Reason for rescheduling</span><textarea value={reason} minLength="3" maxLength="1000" onChange={(event) => setReason(event.target.value)} required /></label><button className="button button-primary auth-submit" disabled={!selectedStartAt}>Submit request</button></form>}
          <div className="booking-support">
            <h3>Need help with this booking?</h3>
            <button type="button" className="text-button" onClick={() => setAction(action === "support" ? "" : "support")}>Contact support</button>
            {action === "support" && <form className="auth-form" onSubmit={sendSupport}><label className="auth-field"><span>Subject</span><input value={supportSubject} onChange={(event) => setSupportSubject(event.target.value)} minLength="3" maxLength="120" required /></label><label className="auth-field"><span>Message</span><textarea value={supportMessage} onChange={(event) => setSupportMessage(event.target.value)} minLength="10" maxLength="3000" required /></label><button className="button button-primary auth-submit">Send to support</button></form>}
          </div>
          {cancellationRequests.map((request) => <p className="estimate-note" key={request._id}>Request: {readableStatus(request.requestType)} · {readableStatus(request.status)} · Refund: {readableStatus(request.refundEligibility)}</p>)}
        </aside>
      </div>
    </section>
  );
}
