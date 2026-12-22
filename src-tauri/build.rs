fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        println!("cargo:rustc-cdylib-link-arg=-Wl,-z,max-page-size=16384");
        println!("cargo:rustc-cdylib-link-arg=-Wl,-z,common-page-size=16384");
        // 静态链接 Android NDK C++ 运行时与 ABI，避免 oboe/cpal 缺失 __cxa_pure_virtual 导致启动闪退
        println!("cargo:rustc-cdylib-link-arg=-static-libstdc++");
        println!("cargo:rustc-link-lib=c++_static");
        println!("cargo:rustc-link-lib=c++abi");
    }
    tauri_build::build()
}
