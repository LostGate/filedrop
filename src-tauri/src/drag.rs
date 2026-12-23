//! Gelen dosyayı panelden dışarı sürükleme. Gezgin'den tutulmuş gibi dosyanın kendisi taşınır,
//! bu yüzden masaüstü, klasör ve dosya kabul eden her uygulama alır.
use std::path::Path;
use windows::core::{Interface, Result, HSTRING};
use windows::Win32::Foundation::{COLORREF, POINT, SIZE};
use windows::Win32::Graphics::Gdi::{DeleteObject, GetObjectW, BITMAP};
use windows::Win32::System::Com::{CoCreateInstance, IDataObject, CLSCTX_INPROC_SERVER};
use windows::Win32::System::Ole::{IDropSource, DROPEFFECT_COPY};
use windows::Win32::UI::Shell::*;

/// Farenin ucundaki resim: fotoğrafsa kendisi, değilse türünün simgesi.
unsafe fn picture(item: &IShellItem, data: &IDataObject) -> Result<()> {
    let bmp = item.cast::<IShellItemImageFactory>()?.GetImage(SIZE { cx: 96, cy: 96 }, SIIGBF_RESIZETOFIT)?;
    let mut b = BITMAP::default();
    GetObjectW(bmp.into(), size_of::<BITMAP>() as i32, Some(&mut b as *mut _ as *mut _));
    let size = SIZE { cx: b.bmWidth, cy: b.bmHeight.abs() };
    let image = SHDRAGIMAGE { sizeDragImage: size, ptOffset: POINT { x: size.cx / 2, y: size.cy / 2 }, hbmpDragImage: bmp, crColorKey: COLORREF(u32::MAX) };
    let set = CoCreateInstance::<_, IDragSourceHelper>(&CLSID_DragDropHelper, None, CLSCTX_INPROC_SERVER)
        .and_then(|h| h.InitializeFromBitmap(&image, data));
    if set.is_err() {
        let _ = DeleteObject(bmp.into()); // Başarılıysa resim artık Windows'undur.
    }
    set
}

unsafe fn pack(path: &Path) -> Result<(IShellItem, IDataObject)> {
    let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path.as_os_str()), None)?;
    let data = item.BindToHandler(None, &BHID_DataObject)?;
    Ok((item, data))
}

/// Fare tuşu bırakılana kadar sürer. Ana iş parçacığında çağrılmalıdır.
/// Yalnızca kopyalamaya izin verilir; dosya gelen klasöründe de kalır.
pub fn run(path: &Path) -> Result<bool> {
    unsafe {
        let (item, data) = pack(path)?;
        let _ = picture(&item, &data); // Resimsiz de taşınır.
        Ok(SHDoDragDrop(None, &data, None::<&IDropSource>, DROPEFFECT_COPY)?.contains(DROPEFFECT_COPY))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::System::Com::{DVASPECT_CONTENT, FORMATETC, TYMED_HGLOBAL};
    use windows::Win32::System::Ole::{OleInitialize, ReleaseStgMedium, CF_HDROP};

    #[test]
    fn carries_the_file_itself() {
        let path = std::env::temp_dir().join(format!("sürükle ş {}.png", uuid::Uuid::new_v4()));
        std::fs::write(&path, include_bytes!("../../ui/icon-180.png")).unwrap();
        unsafe {
            OleInitialize(None).unwrap();
            let (item, data) = pack(&path).unwrap();
            picture(&item, &data).unwrap();
            let want = FORMATETC { cfFormat: CF_HDROP.0, ptd: std::ptr::null_mut(), dwAspect: DVASPECT_CONTENT.0, lindex: -1, tymed: TYMED_HGLOBAL.0 as u32 };
            let mut got = data.GetData(&want).unwrap();
            let mut name = [0u16; 512];
            let n = DragQueryFileW(HDROP(got.u.hGlobal.0), 0, Some(&mut name)) as usize;
            ReleaseStgMedium(&mut got);
            std::fs::remove_file(&path).unwrap();
            assert_eq!(String::from_utf16_lossy(&name[..n]), path.to_string_lossy());
        }
    }
}
