import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

export async function exportTextFile(
  filename: string,
  content: string,
  mimeType: string,
): Promise<'shared_file' | 'shared_text'> {
  if (Platform.OS !== 'web' && FileSystem.cacheDirectory) {
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      const targetUri = `${FileSystem.cacheDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(targetUri, content, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      await Sharing.shareAsync(targetUri, {
        mimeType,
        dialogTitle: filename,
      });
      return 'shared_file';
    }
  }

  await Share.share({
    title: filename,
    message: content,
  });
  return 'shared_text';
}

export interface PickedTextFile {
  name: string;
  content: string;
}

export async function pickTextFile(mimeTypes: string[]): Promise<PickedTextFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: mimeTypes,
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }
  const asset = result.assets[0];
  if (!asset) {
    return null;
  }

  if (Platform.OS === 'web' && 'file' in asset && asset.file instanceof File) {
    return {
      name: asset.name,
      content: await asset.file.text(),
    };
  }

  const content = await FileSystem.readAsStringAsync(asset.uri, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  return {
    name: asset.name,
    content,
  };
}
