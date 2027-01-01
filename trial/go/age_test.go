package app

import "testing"

func TestAdult(t *testing.T) {
	if !IsAdult(30) || IsAdult(3) {
		t.Fatal("age")
	}
}
