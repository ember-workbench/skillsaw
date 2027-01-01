package app;

import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class AgeTest {
  @Test
  void adult() {
    assertTrue(Age.isAdult(30));
    assertFalse(Age.isAdult(3));
  }
}
