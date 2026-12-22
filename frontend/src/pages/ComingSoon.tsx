/** A holding page: there is no backend for creator accounts yet, so it collects nothing. */
export default function ComingSoon() {
  const contact = import.meta.env['VITE_CONTACT_EMAIL'] as string | undefined;
  return (
    <section className="mx-auto w-full max-w-2xl px-5 py-20 md:px-8">
      <h1 className="title-section">Creator accounts are coming soon</h1>
      <p className="mt-5 text-lg">
        We are still building sign-up and storefronts for creators. Until then, the sample
        storefront shows what your customers will see.
      </p>
      {contact && (
        <p className="mt-4">
          Questions? Write to{' '}
          <a href={`mailto:${contact}`} className="font-bold underline">
            {contact}
          </a>
          .
        </p>
      )}
      <p className="mt-8">
        <a href="#/" className="btn btn-lg btn-secondary">
          Back to the home page
        </a>
      </p>
    </section>
  );
}
