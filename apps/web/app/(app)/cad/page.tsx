import { ModelBrowser, type BrowseProps } from '../models/model-browser'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'CAD' }

export default function CADPage(props: BrowseProps) {
  return <ModelBrowser {...props} section="cad" />
}
