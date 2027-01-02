use std::sync::{Arc, Mutex, OnceLock};

use jni::objects::{GlobalRef, JClass, JObject, JValue};
use jni::sys::{jboolean, jlong, JNI_FALSE, JNI_TRUE};
use jni::{JNIEnv, JavaVM};

use super::{AudioPlayer, QueueItem};

static GLOBAL_PLAYER: OnceLock<Arc<dyn AudioPlayer>> = OnceLock::new();
static SERVICE_CALLBACK: OnceLock<Mutex<Option<(JavaVM, GlobalRef)>>> = OnceLock::new();

pub fn register_global_player(player: Arc<dyn AudioPlayer>) {
    let _ = GLOBAL_PLAYER.set(Arc::clone(&player));
    player.set_native_track_observer(Arc::new(|item: &QueueItem, is_playing: bool| {
        notify_android_service(item, is_playing);
    }));
}

fn notify_android_service(item: &QueueItem, is_playing: bool) {
    let Some(lock) = SERVICE_CALLBACK.get() else {
        return;
    };
    let Ok(guard) = lock.lock() else {
        return;
    };
    let Some((vm, service_ref)) = guard.as_ref() else {
        return;
    };
    let Ok(mut env) = vm.attach_current_thread() else {
        return;
    };
    let Ok(j_title) = env.new_string(&item.title) else {
        return;
    };
    let Ok(j_artist) = env.new_string(&item.artist) else {
        return;
    };
    let Ok(j_album) = env.new_string(&item.album) else {
        return;
    };
    let Ok(j_artwork) = env.new_string(&item.artwork_url) else {
        return;
    };
    let _ = env.call_method(
        service_ref.as_obj(),
        "onNativeTrackChanged",
        "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;JZ)V",
        &[
            JValue::Object(&j_title),
            JValue::Object(&j_artist),
            JValue::Object(&j_album),
            JValue::Object(&j_artwork),
            JValue::Long(item.duration_ms as jlong),
            JValue::Bool(if is_playing { JNI_TRUE } else { JNI_FALSE }),
        ],
    );
    if env.exception_check().unwrap_or(false) {
        let _ = env.exception_clear();
    }
}

#[no_mangle]
pub extern "system" fn Java_com_mosheng_desktop_MediaPlaybackService_nativeRegisterService(
    env: JNIEnv,
    _class: JClass,
    service: JObject,
) {
    let Ok(vm) = env.get_java_vm() else {
        return;
    };
    let Ok(global_ref) = env.new_global_ref(service) else {
        return;
    };
    let lock = SERVICE_CALLBACK.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = lock.lock() {
        *guard = Some((vm, global_ref));
    }
}

#[no_mangle]
pub extern "system" fn Java_com_mosheng_desktop_MediaPlaybackService_nativePlay(
    _env: JNIEnv,
    _class: JClass,
) -> jboolean {
    match GLOBAL_PLAYER.get().and_then(|p| p.play().ok()) {
        Some(()) => JNI_TRUE,
        None => JNI_FALSE,
    }
}

#[no_mangle]
pub extern "system" fn Java_com_mosheng_desktop_MediaPlaybackService_nativePause(
    _env: JNIEnv,
    _class: JClass,
) -> jboolean {
    match GLOBAL_PLAYER.get().and_then(|p| p.pause().ok()) {
        Some(()) => JNI_TRUE,
        None => JNI_FALSE,
    }
}

#[no_mangle]
pub extern "system" fn Java_com_mosheng_desktop_MediaPlaybackService_nativeSeek(
    _env: JNIEnv,
    _class: JClass,
    pos_ms: jlong,
) -> jboolean {
    let ms = pos_ms.max(0) as u64;
    match GLOBAL_PLAYER.get().and_then(|p| p.seek(ms).ok()) {
        Some(()) => JNI_TRUE,
        None => JNI_FALSE,
    }
}

#[no_mangle]
pub extern "system" fn Java_com_mosheng_desktop_MediaPlaybackService_nativeNext(
    _env: JNIEnv,
    _class: JClass,
) -> jboolean {
    match GLOBAL_PLAYER.get().and_then(|p| p.play_next(false).ok()) {
        Some(Some(_)) => JNI_TRUE,
        _ => JNI_FALSE,
    }
}

#[no_mangle]
pub extern "system" fn Java_com_mosheng_desktop_MediaPlaybackService_nativePrev(
    _env: JNIEnv,
    _class: JClass,
) -> jboolean {
    match GLOBAL_PLAYER.get().and_then(|p| p.play_prev().ok()) {
        Some(Some(_)) => JNI_TRUE,
        _ => JNI_FALSE,
    }
}
