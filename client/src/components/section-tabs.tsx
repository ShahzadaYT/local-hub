import { TabNav } from '@/components/tab-nav'

// The sidebar has five places; where a place has more than one screen, the screens are tabs.
export const ModelsTabs = () => (
  <TabNav label="Models" tabs={[
    { to: '/models/local', label: 'On this PC' },
    { to: '/models/cloud', label: 'Cloud keys' },
    { to: '/models/chat', label: 'Cloud order' },
  ]} />
)
export const ActivityTabs = () => (
  <TabNav label="Activity" tabs={[
    { to: '/activity/requests', label: 'Requests' },
    { to: '/activity/usage', label: 'Usage' },
  ]} />
)
