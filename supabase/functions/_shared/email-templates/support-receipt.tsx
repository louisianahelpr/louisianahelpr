/// <reference types="npm:@types/react@18.3.1" />

// FTU-0585: the sender's copy of a support request: fixed words only (see _shared/supportReceipt.ts). Never
// render anything the sender typed here.

import * as React from 'npm:react@18.3.1'
import { Heading, Text } from 'npm:@react-email/components@0.0.22'
import { h1, text as textStyle } from './styles.ts'
import { BaseLayout, TransactionalFooter } from './components.tsx'
import { supportReceiptCopy } from '../supportReceipt.ts'

export const SupportReceiptEmail = ({ signedIn }: { signedIn: boolean }) => {
  const c = supportReceiptCopy(signedIn)
  return (
    <BaseLayout preheader={c.preheader} footer={<TransactionalFooter>{c.footer}</TransactionalFooter>}>
      <Heading className="e-h1" style={h1}>{c.heading}</Heading>
      <Text className="e-text" style={textStyle}>{c.body[0]}</Text>
      <Text className="e-text" style={textStyle}>{c.body[1]}</Text>
      <Text className="e-text" style={textStyle}>{c.body[2]}</Text>
    </BaseLayout>
  )
}

export default SupportReceiptEmail
