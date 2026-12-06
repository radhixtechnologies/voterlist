import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Linking, Share } from 'react-native';
import {
  buildBluetoothPlainSlip,
  buildVoterSlipHtml,
  formatVoterWhatsAppText,
} from '../utils/slipFormatter';

export async function printHindiVoterSlip(voter) {
  const html = buildVoterSlipHtml(voter);
  await Print.printAsync({ html });
}

export async function exportAndShareVoterPdf(voter) {
  const html = buildVoterSlipHtml(voter);
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: `Voter Slip - ${voter.epic_number || voter.full_name || 'Voter'}`,
      UTI: 'com.adobe.pdf',
    });
    return { uri, shared: true };
  }
  return { uri, shared: false };
}

export async function shareViaWhatsApp(voter, phoneNumber = '') {
  const message = formatVoterWhatsAppText(voter);
  const digits = String(phoneNumber || voter?.mobile || '').replace(/\D/g, '');
  const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;

  const url = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`
    : `whatsapp://send?text=${encodeURIComponent(message)}`;

  const supported = await Linking.canOpenURL(url).catch(() => false);
  if (supported) {
    await Linking.openURL(url);
    return { method: 'whatsapp' };
  }

  await Share.share({
    title: 'Official Voter Information Slip',
    message,
  });
  return { method: 'share_sheet' };
}

export async function shareTextForBluetoothPrinter(voter) {
  const slip = buildBluetoothPlainSlip(voter);
  await Share.share({
    title: `Print Slip (${voter?.epic_number || 'Voter'})`,
    message: slip,
  });
}
