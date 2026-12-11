import { useState } from 'react';
import {
  ArrowRightIcon,
  CheckIcon,
  CrossIcon,
  FileTextIcon,
  FolderIcon,
  LinkIcon,
  MessageSquareIcon,
  PlusIcon,
} from '../components/Icons';
import Logo from '../components/Logo';
import {
  Badge,
  BrowserMockup,
  Button,
  Card,
  EmptyState,
  Input,
  Loader,
  Modal,
  StatusBadge,
  Textarea,
  useToast,
} from '../components/ui';

export default function DesignSystemPreview() {
  const { addToast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [titleValue, setTitleValue] = useState('E-Commerce Web Store');
  const [requestValue, setRequestValue] = useState(
    'We need an online shop where customers can browse items and pay online.'
  );
  const [validationError, setValidationError] = useState('');
  const [isSimulatingLoad, setIsSimulatingLoad] = useState(false);

  const handleValidateForm = (event) => {
    event.preventDefault();
    if (!titleValue.trim() || !requestValue.trim()) {
      setValidationError('Both project title and client request are required.');
      addToast('Please fill in the required fields.', 'warning');
      return;
    }
    setValidationError('');
    setIsSimulatingLoad(true);
    setTimeout(() => {
      setIsSimulatingLoad(false);
      addToast('Sample form validated cleanly!', 'success');
    }, 650);
  };

  return (
    <div className="min-h-screen bg-white text-black">
      {/* Header */}
      <header className="sticky top-0 z-40 h-20 bg-yellow border-b-2 border-black">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <Logo to="/" />
          <Button to="/projects" variant="secondary">Open workspace</Button>
          <div className="flex items-center gap-3">
            <Badge variant="charcoal">Phase 1</Badge>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setModalOpen(true)}
            >
              Open Modal
            </Button>
          </div>
        </div>
      </header>

      {/* Hero / Theme Overview */}
      <section className="bg-yellow-dots border-b-2 border-black py-12 sm:py-16">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 grid lg:grid-cols-2 gap-10 items-center">
          <div>
            <Badge variant="white" className="mb-4">
              Neo-Brutalism Design System
            </Badge>
            <h1 className="font-heading font-extrabold text-4xl sm:text-5xl lg:text-6xl leading-[1.05] tracking-tight mb-5">
              Phase 1: Theme, Fonts &amp;{' '}
              <span className="text-outlined">Reusable</span> UI
            </h1>
            <p className="text-base sm:text-lg text-black max-w-xl mb-8">
              Cabinet Grotesk headings, Satoshi body text, 2px solid black
              borders, hard zero-blur shadows, and accessible interactive
              components.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <Button
                variant="primary"
                size="lg"
                onClick={() =>
                  addToast('Primary push button works!', 'success')
                }
              >
                <span>Primary Push</span>
                <ArrowRightIcon className="w-5 h-5" />
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() =>
                  addToast('Standard button clicked!', 'info')
                }
              >
                Standard Button
              </Button>
            </div>
          </div>

          <BrowserMockup label="Example" title="briefready.app/preview">
            <div className="space-y-4">
              <div className="p-4 bg-sage border-2 border-black rounded-xl">
                <p className="text-xs font-heading font-extrabold uppercase tracking-wider mb-1">
                  Original Request
                </p>
                <p className="text-sm text-black">
                  &ldquo;We want a simple store so customers can purchase items
                  online and track orders.&rdquo;
                </p>
              </div>
              <div className="p-4 bg-charcoal text-white border-2 border-black rounded-xl space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-heading font-bold">
                    Product Catalog
                  </span>
                  <StatusBadge status="confirmed" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-heading font-bold">
                    Online Payment
                  </span>
                  <StatusBadge status="unclear" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-heading font-bold">
                    Shipping Zones &amp; Tax
                  </span>
                  <StatusBadge status="missing" />
                </div>
              </div>
            </div>
          </BrowserMockup>
        </div>
      </section>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-12">
        {/* Palette & Typography */}
        <section aria-labelledby="palette-heading">
          <h2 id="palette-heading" className="text-2xl sm:text-3xl mb-5">
            Color Tokens &amp; Typography
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {[
              { name: 'Yellow', hex: '#ffe17c', bg: 'bg-yellow', text: 'text-black' },
              { name: 'Charcoal', hex: '#171e19', bg: 'bg-charcoal', text: 'text-white' },
              { name: 'Sage', hex: '#b7c6c2', bg: 'bg-sage', text: 'text-black' },
              { name: 'Dark Gray', hex: '#272727', bg: 'bg-darkgray', text: 'text-white' },
              { name: 'White', hex: '#ffffff', bg: 'bg-white', text: 'text-black' },
              { name: 'Surface', hex: '#f4f4f5', bg: 'bg-surface', text: 'text-black' },
            ].map((swatch) => (
              <Card key={swatch.name} padding="p-4" shadow="sm">
                <div
                  className={`h-14 rounded-lg border-2 border-black mb-3 ${swatch.bg} ${swatch.text} flex items-end p-2 font-heading font-bold text-xs`}
                >
                  {swatch.hex}
                </div>
                <p className="font-heading font-extrabold text-sm">{swatch.name}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Buttons, Badges & Status Badges */}
        <section aria-labelledby="controls-heading" className="grid lg:grid-cols-2 gap-6">
          <Card padding="p-6" shadow="sm">
            <h2 id="controls-heading" className="text-2xl mb-4">
              Buttons
            </h2>
            <div className="flex flex-wrap items-center gap-3 mb-5">
              <Button
                variant="primary"
                onClick={() => addToast('Primary clicked', 'info')}
              >
                <PlusIcon /> Primary
              </Button>
              <Button
                variant="secondary"
                onClick={() => addToast('Secondary clicked', 'info')}
              >
                Secondary
              </Button>
              <Button
                variant="yellow"
                onClick={() => addToast('Yellow clicked', 'warning')}
              >
                Yellow
              </Button>
              <Button
                variant="sage"
                onClick={() => addToast('Sage clicked', 'success')}
              >
                Sage
              </Button>
              <Button
                variant="danger"
                onClick={() => addToast('Error toast preview', 'error')}
              >
                Danger
              </Button>
              <Button variant="secondary" disabled>
                Disabled
              </Button>
            </div>
            <div className="pt-4 border-t-2 border-black flex flex-wrap items-center gap-4">
              <Button
                variant="primary"
                size="lg"
                loading={isSimulatingLoad}
                onClick={() => {
                  setIsSimulatingLoad(true);
                  setTimeout(() => {
                    setIsSimulatingLoad(false);
                    addToast('Push action completed', 'success');
                  }, 700);
                }}
              >
                Large Push Button
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => addToast('Small button clicked', 'info')}
              >
                Small
              </Button>
            </div>
          </Card>

          <Card padding="p-6" shadow="sm">
            <h2 className="text-2xl mb-4">Badges &amp; StatusBadges</h2>
            <div className="space-y-5">
              <div>
                <p className="text-xs font-heading font-extrabold uppercase tracking-wider text-darkgray mb-2">
                  Requirement Status (Icon + Text)
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <StatusBadge status="confirmed" />
                  <StatusBadge status="unclear" />
                  <StatusBadge status="missing" />
                </div>
              </div>

              <div>
                <p className="text-xs font-heading font-extrabold uppercase tracking-wider text-darkgray mb-2">
                  General Badges
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge variant="yellow">Feature</Badge>
                  <Badge variant="sage">Client Answer</Badge>
                  <Badge variant="white">Original Request</Badge>
                  <Badge variant="charcoal">High Priority</Badge>
                </div>
              </div>

              <div>
                <p className="text-xs font-heading font-extrabold uppercase tracking-wider text-darkgray mb-2">
                  Inline SVG Icons
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="w-10 h-10 bg-sage border-2 border-black rounded-lg flex items-center justify-center">
                    <CheckIcon className="w-5 h-5" />
                  </span>
                  <span className="w-10 h-10 bg-yellow border-2 border-black rounded-lg flex items-center justify-center">
                    <FileTextIcon className="w-5 h-5" />
                  </span>
                  <span className="w-10 h-10 bg-white border-2 border-black rounded-lg flex items-center justify-center">
                    <LinkIcon className="w-5 h-5" />
                  </span>
                  <span className="w-10 h-10 bg-surface border-2 border-dashed border-neutral-500 rounded-lg flex items-center justify-center">
                    <CrossIcon className="w-5 h-5" />
                  </span>
                  <span className="w-10 h-10 bg-charcoal text-white border-2 border-black rounded-lg flex items-center justify-center">
                    <MessageSquareIcon className="w-5 h-5" />
                  </span>
                </div>
              </div>
            </div>
          </Card>
        </section>

        {/* Cards Variants */}
        <section aria-labelledby="cards-heading">
          <h2 id="cards-heading" className="text-2xl sm:text-3xl mb-5">
            Card Variants
          </h2>
          <div className="grid md:grid-cols-3 gap-6">
            <Card
              variant="muted"
              borderStyle="dashed-muted"
              shadow="none"
              rounded="3xl"
              className="opacity-75"
            >
              <p className="font-heading font-extrabold text-lg mb-1">
                Problem / Dashed Card
              </p>
              <p className="text-sm text-darkgray">
                Muted surface with 2px dashed border and zero shadow.
              </p>
            </Card>
            <Card variant="yellow" shadow="lg" rounded="3xl">
              <p className="font-heading font-extrabold text-lg mb-1">
                Highlight Yellow Card
              </p>
              <p className="text-sm text-black">
                Primary yellow fill with 2px solid border and 8px hard shadow.
              </p>
            </Card>
            <Card variant="default" shadow="sm" rounded="asymmetric">
              <p className="font-heading font-extrabold text-lg mb-1">
                Asymmetric Example Card
              </p>
              <p className="text-sm text-darkgray">
                Large top-right &amp; bottom-left corners for example requests.
              </p>
            </Card>
          </div>
        </section>

        {/* Inputs, Textarea, Loader, EmptyState */}
        <section aria-labelledby="forms-heading" className="grid lg:grid-cols-2 gap-6">
          <Card padding="p-6" shadow="sm">
            <h2 id="forms-heading" className="text-2xl mb-4">
              Form Controls &amp; Validation
            </h2>
            <form onSubmit={handleValidateForm} className="space-y-4" noValidate>
              <Input
                label="Project Title"
                required
                value={titleValue}
                onChange={(e) => setTitleValue(e.target.value)}
                placeholder="e.g. Boutique E-Commerce Redesign"
                hint="Clear short name for the client brief."
                error={
                  validationError && !titleValue.trim()
                    ? 'Project title is required.'
                    : ''
                }
              />
              <Textarea
                label="Original Client Request"
                required
                rows={4}
                value={requestValue}
                onChange={(e) => setRequestValue(e.target.value)}
                placeholder="Paste raw email, WhatsApp message, or meeting notes..."
                error={
                  validationError && !requestValue.trim()
                    ? 'Client request text is required.'
                    : ''
                }
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button type="submit" variant="primary" loading={isSimulatingLoad}>
                  Validate &amp; Submit
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setTitleValue('');
                    setRequestValue('');
                    setValidationError('');
                  }}
                >
                  Clear Fields
                </Button>
              </div>
            </form>
          </Card>

          <div className="space-y-6">
            <Loader label="Analysing client request..." />
            <EmptyState
              icon={<FolderIcon className="w-7 h-7 text-black" />}
              title="No requirements filtered"
              description="EmptyState component with clear guidance and a working primary action."
              actionLabel="Trigger Toast"
              onAction={() =>
                addToast('EmptyState action triggered!', 'success')
              }
            />
          </div>
        </section>
      </main>

      {/* Modal Demo */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Reusable Modal Component"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setModalOpen(false);
                addToast('Modal action confirmed!', 'success');
              }}
            >
              Confirm Action
            </Button>
          </>
        }
      >
        <p className="text-sm sm:text-base text-black mb-3">
          This modal supports Escape key dismissal, backdrop click, locked body
          scroll, and Neo-Brutalist borders and hard shadows.
        </p>
        <div className="p-3 bg-sage border-2 border-black rounded-xl text-xs font-medium">
          Accessible with <code>role=&quot;dialog&quot;</code> and{' '}
          <code>aria-modal=&quot;true&quot;</code>.
        </div>
      </Modal>
    </div>
  );
}
