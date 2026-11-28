export const languages = [
  ['ja', '日本語'], ['en', 'English'], ['ko', '한국어'], ['zh-Hans', '简体中文'], ['zh-Hant', '繁體中文']
] as const;
export type Language = typeof languages[number][0];

const ja = {
  title: 'GITADORA オーディオプレーヤー', subtitle: 'ローカルオーディオプレーヤー', language: '言語',
  folder: 'ゲームフォルダーを選択', files: 'ファイルを開く', library: '曲ライブラリ', search: '曲名・曲番号で検索',
  songCount: '{0} 曲', trackCount: '{0} トラック', tracks: 'トラック', selectSong: '曲を選択してください',
  selectTrack: 'トラックを選択してください', landing: '本体データを選択', landingDetail: 'contents や data フォルダー、または IFS・BIN・SQ3・VA3 を開けます。',
  local: 'ファイルはブラウザー内で読み込み、アップロードしません。',
  localFallback: '「アップロード」はブラウザーの確認表示です。ファイルは端末内に留まります。',
  emptySearch: '該当する曲はありません。',
  waveform: 'オーディオ波形', position: '再生位置', play: '再生', pause: '一時停止', resume: '再開', stop: '停止',
  export: 'WAV 保存', exported: 'WAV を保存しました。', effects: 'エフェクト', volume: '音量', mispick: 'ミスピック',
  mispickHint: 'ギターとベースのミスピック率。選ばれた音は半音下がります。',
  off: 'オフ', chorus: 'コーラス', delay: 'ディレイ', reverb: 'リバーブ', autoWah: 'オートワウ',
  scanning: '曲ライブラリを読み込み中…', loadingTracks: 'トラックを読み込み中…', loadingOptions: 'データを読み込み中…',
  processing: '音声を処理中…', render: 'ミックス', system: 'システム音楽・音色', enjoy: 'ENJOY 譜面',
  ensemble: 'ギター＋ベース＋ドラム', guitar: 'ギター', drums: 'ドラム', guitarBass: 'ギター＋ベース',
  chart: '譜面', sample: '音色', notes: '{0} ノーツ', hits: '{0} 回発音', missing: '音色未検出 {0} 件', wrong: 'ミスピック {0} 回',
  mono: 'モノラル', stereo: 'ステレオ',
  noFiles: '対応するファイルがありません。ゲームデータのフォルダーか対応ファイルを選択してください。',
  noTracks: '再生可能なトラックが見つかりません。', range: 'ファイルまたはオーディオの範囲が上限を超えています。',
  invalidIfs: 'IFS ヘッダーを認識できません。', invalidKbin: 'IFS ディレクトリまたは曲データベースを読み取れません。',
  invalidBgm: '対応する BMP オーディオではありません。', invalidBank: '有効な VA3 音色パックではありません。',
  invalidChart: '有効な SQ3 譜面ではありません。', invalidAudio: 'オーディオ形式またはデータ範囲に問題があります。',
  noSamples: '対応する音色が見つかりません。', missingParts: 'ミックスには対応する伴奏・譜面・VA3 が必要です。',
  readError: 'ファイルを読み取れません。ファイルを選び直してください。', audioError: '再生を開始できませんでした。もう一度再生を押してください。',
  unsupportedPlayback: 'このブラウザーは音声再生に対応していません。WAV は保存できます。'
};

type Key = keyof typeof ja;
type Messages = Record<Key, string>;
const en: Messages = {
  title: 'GITADORA Audio Player', subtitle: 'Local audio player', language: 'Language',
  folder: 'Choose game folder', files: 'Open files', library: 'Song library', search: 'Search song title or ID',
  songCount: '{0} songs', trackCount: '{0} tracks', tracks: 'Tracks', selectSong: 'Select a song',
  selectTrack: 'Select a track', landing: 'Open your game data', landingDetail: 'Choose a contents or data folder, or open IFS, BIN, SQ3, and VA3 files.',
  local: 'Your browser reads the files locally. No files are uploaded.',
  localFallback: '“Upload” is the browser’s confirmation label. Files stay on this device.',
  emptySearch: 'No matching songs.',
  waveform: 'Audio waveform', position: 'Playback position', play: 'Play', pause: 'Pause', resume: 'Resume', stop: 'Stop',
  export: 'Save WAV', exported: 'WAV saved.', effects: 'Effect', volume: 'Volume', mispick: 'Mispick',
  mispickHint: 'Simulated guitar and bass mispick rate. Selected notes play one semitone lower.',
  off: 'Off', chorus: 'Chorus', delay: 'Delay', reverb: 'Reverb', autoWah: 'Auto Wah',
  scanning: 'Reading the song library…', loadingTracks: 'Reading tracks…', loadingOptions: 'Reading options…',
  processing: 'Rendering audio…', render: 'Mix', system: 'System music and samples', enjoy: 'ENJOY charts',
  ensemble: 'Guitar + Bass + Drums', guitar: 'Guitar', drums: 'Drums', guitarBass: 'Guitar + Bass',
  chart: 'Chart', sample: 'Sample', notes: '{0} notes', hits: '{0} notes triggered', missing: '{0} missing samples', wrong: '{0} mispicks',
  mono: 'Mono', stereo: 'Stereo',
  noFiles: 'No supported files found. Choose a game data folder or supported files.',
  noTracks: 'No playable tracks found.', range: 'The file or audio range exceeds the supported limit.',
  invalidIfs: 'Unrecognized IFS header.', invalidKbin: 'Unable to read the IFS directory or song database.',
  invalidBgm: 'Unsupported BMP audio.', invalidBank: 'Invalid VA3 sample bank.',
  invalidChart: 'Invalid SQ3 chart.', invalidAudio: 'Invalid audio format or data range.',
  noSamples: 'No matching samples found.', missingParts: 'Mixing needs the matching backing track, chart, and VA3 bank.',
  readError: 'Unable to read the file. Select it again.', audioError: 'Playback could not start. Press Play to try again.',
  unsupportedPlayback: 'Audio playback is unavailable in this browser. You can still save WAV files.'
};
const ko: Messages = {
  title: 'GITADORA 오디오 플레이어', subtitle: '로컬 오디오 플레이어', language: '언어',
  folder: '게임 폴더 선택', files: '파일 열기', library: '곡 라이브러리', search: '곡 제목 또는 번호 검색',
  songCount: '{0}곡', trackCount: '트랙 {0}개', tracks: '트랙', selectSong: '곡을 선택하세요',
  selectTrack: '트랙을 선택하세요', landing: '게임 데이터 열기', landingDetail: 'contents 또는 data 폴더나 IFS, BIN, SQ3, VA3 파일을 선택하세요.',
  local: '파일은 브라우저에서만 읽으며 업로드하지 않습니다.',
  localFallback: '‘업로드’는 브라우저 확인창의 문구입니다. 파일은 이 기기에 저장된 상태로 유지됩니다.',
  emptySearch: '검색 결과가 없습니다.',
  waveform: '오디오 파형', position: '재생 위치', play: '재생', pause: '일시 정지', resume: '계속', stop: '정지',
  export: 'WAV 저장', exported: 'WAV를 저장했습니다.', effects: '이펙트', volume: '음량', mispick: '오입력',
  mispickHint: '기타와 베이스의 오입력 비율입니다. 선택된 음은 반음 낮게 재생됩니다.',
  off: '끄기', chorus: '코러스', delay: '딜레이', reverb: '리버브', autoWah: '오토 와우',
  scanning: '곡 라이브러리를 읽는 중…', loadingTracks: '트랙을 읽는 중…', loadingOptions: '데이터를 읽는 중…',
  processing: '오디오를 처리하는 중…', render: '믹스', system: '시스템 음악 및 음색', enjoy: 'ENJOY 채보',
  ensemble: '기타＋베이스＋드럼', guitar: '기타', drums: '드럼', guitarBass: '기타＋베이스',
  chart: '채보', sample: '음색', notes: '노트 {0}개', hits: '재생된 노트 {0}개', missing: '누락된 음색 {0}개', wrong: '오입력 {0}회',
  mono: '모노', stereo: '스테레오',
  noFiles: '지원되는 파일이 없습니다. 게임 데이터 폴더 또는 지원 파일을 선택하세요.',
  noTracks: '재생할 수 있는 트랙이 없습니다.', range: '파일 또는 오디오 데이터가 지원 범위를 초과합니다.',
  invalidIfs: 'IFS 헤더를 인식할 수 없습니다.', invalidKbin: 'IFS 디렉터리 또는 곡 데이터베이스를 읽을 수 없습니다.',
  invalidBgm: '지원되지 않는 BMP 오디오입니다.', invalidBank: '올바르지 않은 VA3 음색 뱅크입니다.',
  invalidChart: '올바르지 않은 SQ3 채보입니다.', invalidAudio: '오디오 형식 또는 데이터 범위가 올바르지 않습니다.',
  noSamples: '일치하는 음색이 없습니다.', missingParts: '믹스하려면 해당 반주, 채보 및 VA3가 필요합니다.',
  readError: '파일을 읽을 수 없습니다. 다시 선택하세요.', audioError: '재생을 시작할 수 없습니다. 재생 버튼을 다시 누르세요.',
  unsupportedPlayback: '이 브라우저에서는 오디오를 재생할 수 없습니다. WAV 파일은 저장할 수 있습니다.'
};
const simplified: Messages = {
  title: 'GITADORA 音频播放器', subtitle: '本地音频播放器', language: '语言',
  folder: '选择游戏目录', files: '打开文件', library: '曲库', search: '搜索曲名或曲号',
  songCount: '{0} 首', trackCount: '{0} 条音轨', tracks: '音轨', selectSong: '请选择曲目',
  selectTrack: '请选择音轨', landing: '打开游戏数据', landingDetail: '选择 contents 或 data 目录，也可以打开 IFS、BIN、SQ3 和 VA3。',
  local: '文件只在本机浏览器读取，不会上传。',
  localFallback: '「上传」是浏览器的选择确认，文件留在本机。',
  emptySearch: '没有匹配的曲目。',
  waveform: '音频波形', position: '播放位置', play: '播放', pause: '暂停', resume: '继续', stop: '停止',
  export: '导出 WAV', exported: '已导出 WAV。', effects: '效果', volume: '音量', mispick: '走音',
  mispickHint: '模拟吉他和贝斯误拨的比例。选中的音符降半音播放。',
  off: '关闭', chorus: '合唱', delay: '延迟', reverb: '混响', autoWah: '自动哇音',
  scanning: '正在读取曲库…', loadingTracks: '正在读取音轨…', loadingOptions: '正在读取选项…',
  processing: '正在渲染音频…', render: '整曲', system: '系统音乐与音色', enjoy: 'ENJOY 谱面',
  ensemble: '吉他＋贝斯＋鼓', guitar: '吉他', drums: '鼓', guitarBass: '吉他＋贝斯',
  chart: '谱面', sample: '音色', notes: '{0} 个音符', hits: '{0} 次触发', missing: '{0} 个音色缺失', wrong: '{0} 次走音',
  mono: '单声道', stereo: '双声道',
  noFiles: '未找到支持的文件。请选择游戏数据目录或支持的文件。',
  noTracks: '未找到可播放的音轨。', range: '文件或音频数据超出支持范围。',
  invalidIfs: '无法识别 IFS 文件头。', invalidKbin: '无法读取 IFS 目录或曲库。',
  invalidBgm: '无法识别 BMP 音频。', invalidBank: 'VA3 音色包无效。',
  invalidChart: 'SQ3 谱面无效。', invalidAudio: '音频格式或数据范围无效。',
  noSamples: '没有可匹配的音色。', missingParts: '混音需要匹配的伴奏、谱面和 VA3 音色包。',
  readError: '无法读取文件，请重新选择。', audioError: '无法开始播放，请再按一次播放。',
  unsupportedPlayback: '此浏览器无法播放音频，仍可导出 WAV。'
};
const traditional: Messages = {
  title: 'GITADORA 音訊播放器', subtitle: '本機音訊播放器', language: '語言',
  folder: '選擇遊戲資料夾', files: '開啟檔案', library: '曲庫', search: '搜尋曲名或曲號',
  songCount: '{0} 首', trackCount: '{0} 條音軌', tracks: '音軌', selectSong: '請選擇曲目',
  selectTrack: '請選擇音軌', landing: '開啟遊戲資料', landingDetail: '選擇 contents 或 data 資料夾，也可以開啟 IFS、BIN、SQ3 和 VA3。',
  local: '檔案只在本機瀏覽器讀取，不會上傳。',
  localFallback: '「上傳」是瀏覽器的選取確認，檔案會留在本機。',
  emptySearch: '沒有符合的曲目。',
  waveform: '音訊波形', position: '播放位置', play: '播放', pause: '暫停', resume: '繼續', stop: '停止',
  export: '匯出 WAV', exported: '已匯出 WAV。', effects: '音效', volume: '音量', mispick: '走音',
  mispickHint: '模擬吉他和貝斯誤撥的比例。選中的音符降半音播放。',
  off: '關閉', chorus: '合唱', delay: '延遲', reverb: '殘響', autoWah: '自動哇音',
  scanning: '正在讀取曲庫…', loadingTracks: '正在讀取音軌…', loadingOptions: '正在讀取選項…',
  processing: '正在算繪音訊…', render: '整曲', system: '系統音樂與音色', enjoy: 'ENJOY 譜面',
  ensemble: '吉他＋貝斯＋鼓', guitar: '吉他', drums: '鼓', guitarBass: '吉他＋貝斯',
  chart: '譜面', sample: '音色', notes: '{0} 個音符', hits: '{0} 次觸發', missing: '{0} 個音色缺失', wrong: '{0} 次走音',
  mono: '單聲道', stereo: '雙聲道',
  noFiles: '找不到支援的檔案。請選擇遊戲資料夾或支援的檔案。',
  noTracks: '找不到可播放的音軌。', range: '檔案或音訊資料超出支援範圍。',
  invalidIfs: '無法辨識 IFS 檔頭。', invalidKbin: '無法讀取 IFS 目錄或曲庫。',
  invalidBgm: '無法辨識 BMP 音訊。', invalidBank: 'VA3 音色包無效。',
  invalidChart: 'SQ3 譜面無效。', invalidAudio: '音訊格式或資料範圍無效。',
  noSamples: '找不到相符的音色。', missingParts: '混音需要相符的伴奏、譜面和 VA3 音色包。',
  readError: '無法讀取檔案，請重新選擇。', audioError: '無法開始播放，請再按一次播放。',
  unsupportedPlayback: '此瀏覽器無法播放音訊，仍可匯出 WAV。'
};
const messages: Record<Language, Messages> = { ja, en, ko, 'zh-Hans': simplified, 'zh-Hant': traditional };
const singularEnglish: Partial<Messages> = { songCount: '{0} song', trackCount: '{0} track',
  notes: '{0} note', hits: '{0} note triggered', missing: '{0} missing sample', wrong: '{0} mispick' };
export type MessageKey = Key;

export function isLanguage(value: string | null): value is Language {
  return languages.some(([id]) => id === value);
}
export function translate(locale: Language, key: MessageKey, value?: number): string {
  const message = (locale === 'en' && value === 1 ? singularEnglish[key] : undefined) ?? messages[locale][key];
  return value === undefined ? message : message.replace('{0}', new Intl.NumberFormat(locale).format(value));
}
