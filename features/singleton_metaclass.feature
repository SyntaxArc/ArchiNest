Feature: Singleton Metaclass
  Mirrors ArchiPy singleton_metaclass.feature. TypeScript has no metaclasses, so the Singleton metaclass and the singleton decorator of ArchiPy are one Singleton class decorator. JavaScript runs a constructor to completion on one thread, so there is nothing to lock and the four thread safety scenarios of ArchiPy are not applicable: the two thread-safe metaclass scenarios, the decorator under concurrency and the singleton without locking. A subclass that declares its own constructor or fields must be decorated too.

  Scenario: Repeated instantiation returns the same instance
    Given a class using the Singleton metaclass
    When the singleton class is instantiated twice
    Then both singleton instances are the same object
    And the singleton constructor ran 1 times

  Scenario: Constructor arguments after the first call are ignored
    Given a class using the Singleton metaclass
    When the singleton class is instantiated with value 10 and then with value 20
    Then both singleton instances are the same object
    And the singleton instance value is 10

  Scenario: Different singleton classes have independent instances
    Given two classes using the Singleton metaclass
    When each singleton class is instantiated
    Then the two singleton instances are different objects

  Scenario: A subclass of a singleton class has its own instance
    Given a class using the Singleton metaclass
    And a subclass of that singleton class
    When the singleton class and its subclass are instantiated
    Then the two singleton instances are different objects

  Scenario: The singleton decorator returns one instance and runs the constructor once
    Given a class using the singleton decorator
    When the singleton class is instantiated with value 10 and then with value 20
    Then both singleton instances are the same object
    And the singleton instance value is 10
    And the singleton constructor ran 1 times

  Scenario: The singleton decorator keeps the decorated name a class
    Given a class using the singleton decorator
    When the singleton class is instantiated twice
    Then the singleton instances are instances of the decorated class

  Scenario: The singleton decorator gives a subclass its own instance
    Given a class using the singleton decorator
    And a subclass of that singleton class
    When the singleton class and its subclass are instantiated
    Then the two singleton instances are different objects

  Scenario: A singleton constructor may create another singleton without deadlocking
    Given a singleton class whose constructor creates another singleton
    When the outer singleton class is instantiated
    Then the inner singleton instance was created

  Scenario: A singleton key gives one instance for every key
    Given a singleton class keyed by its value
    When the singleton class is instantiated with values 1, 2 and 1
    Then the first and third singleton instances are the same object
    And the first and second singleton instances are different objects

