import { ModelBrowser, type BrowseProps } from '../models/model-browser'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Models' }

export default function ModelsPage(props: BrowseProps) {
  return <ModelBrowser {...props} section="models" />
}
