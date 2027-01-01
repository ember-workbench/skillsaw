package app

import kotlin.test.*

class AgeTest {
    @Test
    fun adult() {
        assertTrue(Age().isAdult(30))
        assertFalse(Age().isAdult(3))
    }
}
