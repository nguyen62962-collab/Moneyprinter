// Settings page shown inside the Zepp phone app
// (Profile → Amazfit T-Rex 2 → App settings → Bản đồ).

const MODES = [
  { name: 'Theo link Google Maps', value: 'auto' },
  { name: 'Xe máy', value: 'motorbike' },
  { name: 'Ô tô', value: 'drive' },
  { name: 'Đi bộ', value: 'walk' },
  { name: 'Xe đạp', value: 'bike' },
]

const card = {
  marginTop: '12px',
  padding: '12px',
  borderRadius: '10px',
  background: '#ffffff',
  border: '1px solid #e0e0e0',
}
const hint = { fontSize: '12px', color: '#5f6368', lineHeight: '18px' }

AppSettingsPage({
  build(props) {
    const s = props.settingsStorage
    const status = s.getItem('status') || 'Chưa có tuyến đường.'
    const link = s.getItem('link') || ''

    return View({ style: { padding: '12px 16px', background: '#f1f3f4' } }, [
      View({ style: { display: 'flex', flexDirection: 'row', alignItems: 'center' } }, [
        Text({ bold: true, style: { fontSize: '20px', color: '#1a73e8' } }, 'Bản đồ dẫn đường'),
      ]),
      Text(
        { paragraph: true, style: hint },
        'Trong Google Maps: chọn điểm đến → Chỉ đường → Chia sẻ → Sao chép đường liên kết, rồi dán vào ô bên dưới.'
      ),

      View({ style: card }, [
        TextInput({
          label: 'Link Google Maps',
          placeholder: 'https://maps.app.goo.gl/...',
          value: link,
          maxLength: 4000,
          subStyle: { color: '#202124', fontSize: '14px', wordBreak: 'break-all' },
          onChange: (val) => s.setItem('link', (val || '').trim()),
        }),
        Text(
          { paragraph: true, style: Object.assign({}, hint, { marginTop: '8px' }) },
          'Cũng nhận: link google.com/maps/dir/..., link địa điểm, hoặc toạ độ "21.0285,105.8542" (nhiều điểm cách nhau bằng dấu ;).'
        ),
        View({ style: { display: 'flex', flexDirection: 'row', marginTop: '10px' } }, [
          Button({
            label: 'Tính lại tuyến',
            style: {
              fontSize: '13px',
              borderRadius: '20px',
              background: '#1a73e8',
              color: 'white',
              padding: '0 16px',
              marginRight: '8px',
            },
            onClick: () => s.setItem('refresh', String(Date.now())),
          }),
          Button({
            label: 'Xoá',
            style: { fontSize: '13px', borderRadius: '20px', background: '#d93025', color: 'white', padding: '0 16px' },
            onClick: () => s.setItem('link', ''),
          }),
        ]),
      ]),

      View({ style: card }, [
        Text({ bold: true, style: { fontSize: '14px' } }, 'Trạng thái'),
        Text(
          {
            paragraph: true,
            style: {
              fontSize: '13px',
              lineHeight: '20px',
              marginTop: '6px',
              color: status.indexOf('✗') === 0 ? '#d93025' : status.indexOf('✓') === 0 ? '#188038' : '#202124',
              whiteSpace: 'pre-wrap',
            },
          },
          status
        ),
      ]),

      View({ style: card }, [
        Select({
          label: 'Phương tiện',
          options: MODES,
          value: s.getItem('mode') || 'auto',
          onChange: (val) => s.setItem('mode', val),
        }),
        Toggle({
          label: 'Vẽ các con đường xung quanh (OpenStreetMap)',
          value: s.getItem('roads') !== '0',
          onChange: (val) => s.setItem('roads', val ? '1' : '0'),
        }),
      ]),

      View({ style: card }, [
        Text({ bold: true, style: { fontSize: '14px' } }, 'Google Maps API key (không bắt buộc)'),
        Text(
          { paragraph: true, style: hint },
          'Không có key: tuyến được tính lại bằng OpenStreetMap theo đúng điểm đi/đến trong link, có thể khác chút so với Google. ' +
            'Có key (bật Routes API trong Google Cloud): dùng chính tuyến của Google, chỉ dẫn tiếng Việt, chế độ xe máy và tình trạng giao thông.'
        ),
        TextInput({
          label: 'API key',
          placeholder: 'AIza...',
          value: s.getItem('apiKey') || '',
          subStyle: { color: '#202124', fontSize: '13px', wordBreak: 'break-all' },
          onChange: (val) => s.setItem('apiKey', (val || '').trim()),
        }),
      ]),
    ])
  },
})
