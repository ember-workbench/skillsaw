pub fn is_adult(age: u32) -> bool {
    age >= 18
}
pub fn double(n: u32) -> u32 {
    n * 2
}
#[test]
fn adult() {
    assert!(is_adult(30));
    assert!(!is_adult(3));
}
